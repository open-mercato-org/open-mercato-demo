import { randomUUID } from 'node:crypto'
import type { EntityManager, RequiredEntityData } from '@mikro-orm/postgresql'
import { registerCommand, type CommandHandler, type CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { withAtomicFlush } from '@open-mercato/shared/lib/commands/flush'
import { extractUndoPayload } from '@open-mercato/shared/lib/commands/undo'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import type { CrudEventsConfig, CrudIndexerConfig } from '@open-mercato/shared/lib/crud/types'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { reportError } from '@open-mercato/telemetry'
import {
  CRM_INTERACTION_SOURCE,
  CRM_INTERACTION_TYPE,
  TOUCH_ENTITY_ID,
  TOUCH_RESOURCE_KIND,
  type OutreachState,
  type TouchAction,
  type TouchOutcome,
} from '../data/constants'
import { OutreachDraft, OutreachTouch } from '../data/entities'
import {
  touchLogSchema,
  touchOutcomeUpdateSchema,
  type CallBookedPayload,
  type TouchLogInput,
  type TouchOutcomeUpdateInput,
} from '../data/validators'
import { emitOutreachEvent } from '../events'
import { serializeTouch, type TouchSnapshot } from '../lib/serialization'
import { canTransitionOutcome, decideOwnerOrOperator, isOutcomeAllowedForAction, nextOutreachState } from '../lib/guards'
import { requirePeerProspect, resolveOutreachPeers, type PeerProspect } from '../lib/peers'
import { setProspectOutreachState } from '../lib/prospectState'
import { findDraft, findPendingConnectionRequest, findTouch } from '../lib/queries'
import { executeCommand, withoutRequest, type OutreachScope } from '../lib/runtime'
import { computeFollowUpDueAt } from '../lib/sweep'
import { draftCrudEvents, draftCrudIndexer } from './drafts'
import {
  actorUserId,
  emitOutreachCrud,
  enforceOptimisticLock,
  forkEm,
  isAgentPrincipal,
  parseCommandInput,
  resolveScope,
  resolveUndoScope,
  throwAccessDenied,
  throwGuardViolation,
} from './shared'

const logger = createLogger('outreach').child({ component: 'touches' })

export { serializeTouch, type TouchSnapshot }

type TouchUndo = {
  before: TouchSnapshot | null
  after: TouchSnapshot | null
  previousState: OutreachState | null
  nextState: OutreachState | null
  draftStatusBefore: string | null
}

export type TouchLogResult = { id: string; outreachState: OutreachState | null; customerInteractionId: string | null }
export type TouchOutcomeResult = { id: string; outcome: TouchOutcome; outreachState: OutreachState | null; previousState: OutreachState | null }

export const touchCrudEvents: CrudEventsConfig<OutreachTouch> = {
  module: 'outreach',
  entity: 'touch',
  persistent: true,
  buildPayload: (ctx) => ({
    id: ctx.identifiers.id,
    tenantId: ctx.identifiers.tenantId,
    organizationId: ctx.identifiers.organizationId,
    prospectId: ctx.entity?.prospectId ?? null,
    customerPersonId: ctx.entity?.customerPersonId ?? null,
    action: ctx.entity?.action ?? null,
    outcome: ctx.entity?.outcome ?? null,
  }),
}

export const touchCrudIndexer: CrudIndexerConfig<OutreachTouch> = { entityType: TOUCH_ENTITY_ID }

async function requireTouch(em: EntityManager, scope: OutreachScope, id: string): Promise<OutreachTouch> {
  const touch = await findTouch(em, scope, id)
  if (!touch) throw new CrudHttpError(404, { error: 'outreach.errors.touchNotFound', code: 'touch_not_found' })
  return touch
}

async function authorizeActor(ctx: CommandRuntimeContext, em: EntityManager, scope: OutreachScope, prospect: PeerProspect): Promise<string | null> {
  const actor = actorUserId(ctx)
  const decision = decideOwnerOrOperator({
    actorUserId: actor,
    systemActor: ctx.systemActor === true,
    isAgent: await isAgentPrincipal(em, scope, actor),
    ownerUserId: prospect.ownerUserId,
    operatorUserId: prospect.operatorUserId,
  })
  if (!decision.allowed) await throwAccessDenied(decision.code)
  return actor
}

async function mirrorToCrm(
  ctx: CommandRuntimeContext,
  scope: OutreachScope,
  touch: OutreachTouch,
): Promise<string | null> {
  try {
    const { translate } = await resolveTranslations()
    const title = translate('outreach.crm.interactionTitle', 'Outreach: {action} ({channel})', {
      action: translate(`outreach.touch.action.${touch.action}`, touch.action),
      channel: translate(`outreach.touch.channel.${touch.channel}`, touch.channel),
    })
    const body = [touch.text, touch.note].filter((part): part is string => typeof part === 'string' && part.length > 0).join('\n\n')
    const result = await executeCommand<Record<string, unknown>, { interactionId?: string }>(
      withoutRequest(ctx),
      'customers.interactions.create',
      {
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
        entityId: touch.customerPersonId,
        interactionType: CRM_INTERACTION_TYPE,
        title: title.slice(0, 500),
        body: body.length > 0 ? body : null,
        status: 'done',
        occurredAt: touch.occurredAt,
        authorUserId: touch.senderUserId,
        ownerUserId: touch.ownerUserId ?? null,
        source: CRM_INTERACTION_SOURCE,
      },
    )
    return typeof result?.interactionId === 'string' ? result.interactionId : null
  } catch (err) {
    logger.warn('CRM interaction mirror failed; the touch is kept', { touchId: touch.id, err })
    reportError(err, { module: 'outreach', code: 'outreach.crm_mirror_failed', attributes: { touchId: touch.id } })
    return null
  }
}

async function deleteCrmInteraction(ctx: CommandRuntimeContext, interactionId: string | null): Promise<void> {
  if (!interactionId) return
  try {
    await executeCommand<Record<string, unknown>, unknown>(withoutRequest(ctx), 'customers.interactions.delete', { id: interactionId })
  } catch (err) {
    logger.warn('CRM interaction removal failed during undo', { interactionId, err })
    reportError(err, { module: 'outreach', code: 'outreach.crm_mirror_undo_failed', attributes: { interactionId } })
  }
}

async function emitTouchLifecycle(
  eventId: 'outreach.touch.logged' | 'outreach.touch.outcome_changed',
  touch: OutreachTouch,
  extra: Record<string, unknown> = {},
): Promise<void> {
  await emitOutreachEvent(
    eventId,
    {
      id: touch.id,
      touchId: touch.id,
      prospectId: touch.prospectId,
      customerPersonId: touch.customerPersonId,
      draftId: touch.draftId ?? null,
      channel: touch.channel,
      action: touch.action,
      outcome: touch.outcome,
      senderUserId: touch.senderUserId,
      ownerUserId: touch.ownerUserId ?? null,
      tenantId: touch.tenantId,
      organizationId: touch.organizationId,
      ...extra,
    },
    { persistent: true, tenantId: touch.tenantId, organizationId: touch.organizationId },
  )
}

export function buildCallBookedPayload(touch: OutreachTouch, prospect: PeerProspect): CallBookedPayload {
  return {
    prospectId: touch.prospectId,
    personId: touch.customerPersonId,
    companyId: touch.customerCompanyId ?? prospect.customerCompanyId ?? null,
    ownerUserId: prospect.ownerUserId ?? touch.ownerUserId ?? null,
    touchId: touch.id,
    tenantId: touch.tenantId,
    organizationId: touch.organizationId,
  }
}

async function emitCallBooked(touch: OutreachTouch, prospect: PeerProspect): Promise<void> {
  await emitOutreachEvent('outreach.call.booked', buildCallBookedPayload(touch, prospect), {
    persistent: true,
    tenantId: touch.tenantId,
    organizationId: touch.organizationId,
  })
}

async function applyStateTransition(
  ctx: CommandRuntimeContext,
  scope: OutreachScope,
  prospect: PeerProspect,
  touch: { action: TouchAction; outcome: TouchOutcome },
  reason: string,
): Promise<OutreachState | null> {
  const next = nextOutreachState(touch, prospect.outreachState)
  if (!next || next === prospect.outreachState) return null
  await setProspectOutreachState(ctx, scope, prospect.id, next, reason)
  return next
}

async function buildTouchLog(label: [string, string], resourceId: string, undo: TouchUndo) {
  const { translate } = await resolveTranslations()
  const reference = undo.after ?? undo.before
  return {
    actionLabel: translate(label[0], label[1]),
    resourceKind: TOUCH_RESOURCE_KIND,
    resourceId,
    parentResourceKind: 'customers.person',
    parentResourceId: reference?.customerPersonId ?? null,
    tenantId: reference?.tenantId ?? null,
    organizationId: reference?.organizationId ?? null,
    snapshotBefore: undo.before,
    snapshotAfter: undo.after,
    payload: { undo },
  }
}

const logTouchCommand: CommandHandler<TouchLogInput, TouchLogResult & { undo: TouchUndo }> = {
  id: 'outreach.touch.log',
  isUndoable: true,
  async execute(rawInput, ctx) {
    const input = parseCommandInput(touchLogSchema, rawInput)
    const scope = resolveScope(ctx, rawInput)
    const em = forkEm(ctx)
    const peers = resolveOutreachPeers(ctx.container)
    const prospect = await requirePeerProspect(peers, scope, input.prospectId)
    const actor = await authorizeActor(ctx, em, scope, prospect)
    const sender = actor ?? prospect.operatorUserId ?? prospect.ownerUserId
    if (!sender) throw new CrudHttpError(422, { error: 'outreach.errors.senderRequired', code: 'sender_required' })
    const pending = await findPendingConnectionRequest(em, scope, prospect.id)
    if (pending) await throwGuardViolation({ status: 409, code: 'connection_pending', details: { touchId: pending.id } })
    const outcome: TouchOutcome = input.outcome ?? 'pending'
    if (!isOutcomeAllowedForAction(input.action, outcome)) {
      throw new CrudHttpError(422, { error: 'outreach.errors.invalidOutcome', code: 'invalid_outcome', fieldErrors: { outcome: 'outreach.errors.invalidOutcome' } })
    }
    let draft: OutreachDraft | null = null
    if (input.draftId) {
      draft = await findDraft(em, scope, input.draftId)
      if (!draft || draft.prospectId !== prospect.id) {
        throw new CrudHttpError(404, { error: 'outreach.errors.draftNotFound', code: 'draft_not_found' })
      }
      await enforceOptimisticLock(ctx, draft, 'outreach.draft')
      if (draft.status !== 'approved') {
        throw new CrudHttpError(409, { error: 'outreach.errors.draftNotApproved', code: 'draft_not_approved' })
      }
    }
    const draftStatusBefore = draft?.status ?? null
    const occurredAt = input.occurredAt ?? new Date()
    const followUpDueAt = outcome === 'pending' || outcome === 'no_reply' ? computeFollowUpDueAt(input.action, occurredAt) : null
    let touch!: OutreachTouch
    await withAtomicFlush(
      em,
      [
        () => {
          touch = em.create(OutreachTouch, {
            id: randomUUID(),
            tenantId: scope.tenantId,
            organizationId: scope.organizationId,
            prospectId: prospect.id,
            customerPersonId: prospect.customerPersonId,
            customerCompanyId: prospect.customerCompanyId,
            draftId: draft?.id ?? null,
            channel: input.channel,
            action: input.action,
            outcome,
            outcomeAt: outcome === 'pending' ? null : occurredAt,
            senderUserId: sender,
            ownerUserId: prospect.ownerUserId,
            occurredAt,
            text: input.text ?? (draft ? [draft.subject, draft.body].filter(Boolean).join('\n\n') : null),
            note: input.note ?? null,
            followUpDueAt,
          } as RequiredEntityData<OutreachTouch>)
          em.persist(touch)
          if (draft) {
            draft.status = 'sent'
            draft.updatedAt = new Date()
          }
        },
      ],
      { transaction: true, label: 'outreach.touch.log' },
    )
    const interactionId = await mirrorToCrm(ctx, scope, touch)
    if (interactionId) {
      await withAtomicFlush(em, [() => { touch.customerInteractionId = interactionId }], { transaction: true, label: 'outreach.touch.log.crm' })
    }
    await emitOutreachCrud(ctx, { action: 'created', entity: touch, events: touchCrudEvents, indexer: touchCrudIndexer, resourceKind: TOUCH_RESOURCE_KIND })
    if (draft) {
      await emitOutreachCrud(ctx, { action: 'updated', entity: draft, events: draftCrudEvents, indexer: draftCrudIndexer, resourceKind: 'outreach.draft' })
    }
    const nextState = await applyStateTransition(ctx, scope, prospect, touch, `outreach.touch.${touch.action}.${touch.outcome}`)
    await emitTouchLifecycle('outreach.touch.logged', touch, { outreachState: nextState ?? prospect.outreachState })
    if (touch.outcome === 'call_booked') await emitCallBooked(touch, prospect)
    return {
      id: touch.id,
      outreachState: nextState,
      customerInteractionId: interactionId,
      undo: {
        before: null,
        after: serializeTouch(touch),
        previousState: nextState ? prospect.outreachState : null,
        nextState,
        draftStatusBefore,
      },
    }
  },
  buildLog: async ({ result }) => buildTouchLog(['outreach.audit.touch.log', 'Log outreach touch'], result.id, result.undo),
  undo: async ({ logEntry, ctx }) => {
    const undo = extractUndoPayload<TouchUndo>(logEntry)
    const after = undo?.after
    if (!undo || !after) return
    const scope = resolveUndoScope(ctx, after)
    const em = forkEm(ctx)
    const touch = await findTouch(em, scope, after.id)
    const draft = after.draftId ? await findDraft(em, scope, after.draftId) : null
    await withAtomicFlush(
      em,
      [
        () => {
          if (touch) touch.deletedAt = new Date()
          if (draft && draft.status === 'sent' && undo.draftStatusBefore === 'approved') {
            draft.status = 'approved'
            draft.updatedAt = new Date()
          }
        },
      ],
      { transaction: true, label: 'outreach.touch.log.undo' },
    )
    if (touch) await emitOutreachCrud(ctx, { action: 'deleted', entity: touch, events: touchCrudEvents, indexer: touchCrudIndexer, resourceKind: TOUCH_RESOURCE_KIND, undo: true })
    if (draft) await emitOutreachCrud(ctx, { action: 'updated', entity: draft, events: draftCrudEvents, indexer: draftCrudIndexer, resourceKind: 'outreach.draft', undo: true })
    await deleteCrmInteraction(ctx, after.customerInteractionId)
    if (undo.previousState) await setProspectOutreachState(ctx, scope, after.prospectId, undo.previousState, 'outreach.touch.log.undo')
  },
}

const recordOutcomeCommand: CommandHandler<TouchOutcomeUpdateInput, TouchOutcomeResult & { undo: TouchUndo }> = {
  id: 'outreach.touch.record_outcome',
  isUndoable: true,
  async execute(rawInput, ctx) {
    const input = parseCommandInput(touchOutcomeUpdateSchema, rawInput)
    const scope = resolveScope(ctx, rawInput)
    const em = forkEm(ctx)
    const touch = await requireTouch(em, scope, input.id)
    await enforceOptimisticLock(ctx, touch, TOUCH_RESOURCE_KIND)
    const peers = resolveOutreachPeers(ctx.container)
    const prospect = await requirePeerProspect(peers, scope, touch.prospectId)
    await authorizeActor(ctx, em, scope, prospect)
    if (ctx.systemActor !== true) {
      const pending = await findPendingConnectionRequest(em, scope, touch.prospectId)
      if (pending && pending.id !== touch.id) {
        await throwGuardViolation({ status: 409, code: 'connection_pending', details: { touchId: pending.id } })
      }
    }
    if (!canTransitionOutcome(touch.action, touch.outcome, input.outcome)) {
      throw new CrudHttpError(422, {
        error: 'outreach.errors.invalidOutcomeTransition',
        code: 'invalid_outcome_transition',
        details: { from: touch.outcome, to: input.outcome, action: touch.action },
      })
    }
    const before = serializeTouch(touch)
    const now = new Date()
    await withAtomicFlush(
      em,
      [
        () => {
          touch.outcome = input.outcome
          touch.outcomeAt = now
          if (input.note) touch.note = input.note
          touch.updatedAt = now
        },
      ],
      { transaction: true, label: 'outreach.touch.record_outcome' },
    )
    await emitOutreachCrud(ctx, { action: 'updated', entity: touch, events: touchCrudEvents, indexer: touchCrudIndexer, resourceKind: TOUCH_RESOURCE_KIND })
    const nextState = await applyStateTransition(ctx, scope, prospect, touch, `outreach.outcome.${touch.action}.${touch.outcome}`)
    await emitTouchLifecycle('outreach.touch.outcome_changed', touch, {
      previousOutcome: before.outcome,
      outreachState: nextState ?? prospect.outreachState,
    })
    if (touch.outcome === 'call_booked') await emitCallBooked(touch, prospect)
    return {
      id: touch.id,
      outcome: touch.outcome,
      outreachState: nextState,
      previousState: nextState ? prospect.outreachState : null,
      undo: { before, after: serializeTouch(touch), previousState: nextState ? prospect.outreachState : null, nextState, draftStatusBefore: null },
    }
  },
  buildLog: async ({ result }) => buildTouchLog(['outreach.audit.touch.outcome', 'Record touch outcome'], result.id, result.undo),
  undo: async ({ logEntry, ctx }) => {
    const undo = extractUndoPayload<TouchUndo>(logEntry)
    const before = undo?.before
    if (!undo || !before) return
    const scope = resolveUndoScope(ctx, before)
    const em = forkEm(ctx)
    const touch = await requireTouch(em, scope, before.id)
    await withAtomicFlush(
      em,
      [
        () => {
          touch.outcome = before.outcome
          touch.outcomeAt = before.outcomeAt ? new Date(before.outcomeAt) : null
          touch.note = before.note
          touch.updatedAt = new Date()
        },
      ],
      { transaction: true, label: 'outreach.touch.record_outcome.undo' },
    )
    await emitOutreachCrud(ctx, { action: 'updated', entity: touch, events: touchCrudEvents, indexer: touchCrudIndexer, resourceKind: TOUCH_RESOURCE_KIND, undo: true })
    if (undo.previousState) await setProspectOutreachState(ctx, scope, before.prospectId, undo.previousState, 'outreach.touch.record_outcome.undo')
  },
}

registerCommand(logTouchCommand)
registerCommand(recordOutcomeCommand)
