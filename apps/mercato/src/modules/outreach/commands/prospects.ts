import { randomUUID } from 'node:crypto'
import type { RequiredEntityData } from '@mikro-orm/postgresql'
import { registerCommand, type CommandHandler } from '@open-mercato/shared/lib/commands'
import { withAtomicFlush } from '@open-mercato/shared/lib/commands/flush'
import { extractUndoPayload } from '@open-mercato/shared/lib/commands/undo'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import type { CrudIndexerConfig } from '@open-mercato/shared/lib/crud/types'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { HOLD_ENTITY_ID, HOLD_RESOURCE_KIND, PROSPECTS_MANAGER_FEATURE, type OutreachState } from '../data/constants'
import { OutreachProspectHold } from '../data/entities'
import { prospectHoldSchema, prospectResumeSchema, type ProspectHoldInput, type ProspectResumeInput } from '../data/validators'
import { emitOutreachEvent } from '../events'
import { requirePeerProspect, resolveProspectService } from '../lib/peers'
import { setProspectOutreachState } from '../lib/prospectState'
import { findLatestHold } from '../lib/queries'
import {
  actorUserId,
  emitOutreachCrud,
  forkEm,
  isAgentPrincipal,
  parseCommandInput,
  resolveScope,
  resolveUndoScope,
  throwAccessDenied,
  toIso,
  userHasFeatures,
} from './shared'

type HoldSnapshot = {
  id: string
  tenantId: string
  organizationId: string
  prospectId: string
  unansweredCount: number
  heldAt: string | null
  resumedAt: string | null
  resumedByUserId: string | null
  resumeReason: string | null
}

type HoldUndo = {
  prospectId: string
  tenantId: string
  organizationId: string
  before: HoldSnapshot | null
  after: HoldSnapshot | null
  previousState: OutreachState
}

const holdIndexer: CrudIndexerConfig<OutreachProspectHold> = { entityType: HOLD_ENTITY_ID }

function serializeHold(hold: OutreachProspectHold): HoldSnapshot {
  return {
    id: hold.id,
    tenantId: hold.tenantId,
    organizationId: hold.organizationId,
    prospectId: hold.prospectId,
    unansweredCount: hold.unansweredCount,
    heldAt: toIso(hold.heldAt),
    resumedAt: toIso(hold.resumedAt),
    resumedByUserId: hold.resumedByUserId ?? null,
    resumeReason: hold.resumeReason ?? null,
  }
}

function requireProspectService(container: { resolve: <T = unknown>(name: string) => T }) {
  const service = resolveProspectService(container)
  if (!service) throw new CrudHttpError(503, { error: 'outreach.errors.peersUnavailable', code: 'peers_unavailable' })
  return { prospects: service }
}

async function buildHoldLog(label: [string, string], undo: HoldUndo, prospectId: string) {
  const { translate } = await resolveTranslations()
  const reference = undo.after ?? undo.before ?? { id: prospectId, tenantId: undo.tenantId, organizationId: undo.organizationId }
  return {
    actionLabel: translate(label[0], label[1]),
    resourceKind: HOLD_RESOURCE_KIND,
    resourceId: reference?.id ?? prospectId,
    parentResourceKind: 'prospects.prospect',
    parentResourceId: prospectId,
    tenantId: reference?.tenantId ?? null,
    organizationId: reference?.organizationId ?? null,
    snapshotBefore: undo.before,
    snapshotAfter: undo.after,
    payload: { undo },
  }
}

const holdCommand: CommandHandler<ProspectHoldInput, { prospectId: string; holdId: string | null; undo: HoldUndo }> = {
  id: 'outreach.prospect.hold',
  isUndoable: true,
  async execute(rawInput, ctx) {
    const input = parseCommandInput(prospectHoldSchema, rawInput)
    const scope = resolveScope(ctx, rawInput)
    const em = forkEm(ctx)
    const prospect = await requirePeerProspect(requireProspectService(ctx.container), scope, input.prospectId)
    if (prospect.outreachState === 'on_hold' || prospect.outreachState === 'converted') {
      return { prospectId: prospect.id, holdId: null, undo: { ...scope, prospectId: prospect.id, before: null, after: null, previousState: prospect.outreachState } }
    }
    let hold!: OutreachProspectHold
    await withAtomicFlush(
      em,
      [
        () => {
          hold = em.create(OutreachProspectHold, {
            id: randomUUID(),
            tenantId: scope.tenantId,
            organizationId: scope.organizationId,
            prospectId: prospect.id,
            unansweredCount: input.unansweredCount,
            heldAt: new Date(),
          } as RequiredEntityData<OutreachProspectHold>)
          em.persist(hold)
        },
      ],
      { transaction: true, label: 'outreach.prospect.hold' },
    )
    await emitOutreachCrud(ctx, { action: 'created', entity: hold, indexer: holdIndexer, resourceKind: HOLD_RESOURCE_KIND })
    await setProspectOutreachState(ctx, scope, prospect.id, 'on_hold', 'outreach.sweep.unanswered')
    await emitOutreachEvent(
      'outreach.prospect.on_hold',
      {
        id: prospect.id,
        prospectId: prospect.id,
        holdId: hold.id,
        unansweredCount: input.unansweredCount,
        ownerUserId: prospect.ownerUserId,
        operatorUserId: prospect.operatorUserId,
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
      },
      { persistent: true, tenantId: scope.tenantId, organizationId: scope.organizationId },
    )
    return { prospectId: prospect.id, holdId: hold.id, undo: { ...scope, prospectId: prospect.id, before: null, after: serializeHold(hold), previousState: prospect.outreachState } }
  },
  buildLog: async ({ result }) => {
    if (!result.holdId) return { skipLog: true }
    return buildHoldLog(['outreach.audit.prospect.hold', 'Put prospect on hold'], result.undo, result.prospectId)
  },
  undo: async ({ logEntry, ctx }) => {
    const undo = extractUndoPayload<HoldUndo>(logEntry)
    const after = undo?.after
    if (!undo || !after) return
    const scope = resolveUndoScope(ctx, after)
    const em = forkEm(ctx)
    const hold = await findLatestHold(em, scope, after.prospectId)
    if (hold && hold.id === after.id) {
      await withAtomicFlush(em, [() => { hold.deletedAt = new Date() }], { transaction: true, label: 'outreach.prospect.hold.undo' })
      await emitOutreachCrud(ctx, { action: 'deleted', entity: hold, indexer: holdIndexer, resourceKind: HOLD_RESOURCE_KIND, undo: true })
    }
    await setProspectOutreachState(ctx, scope, after.prospectId, undo.previousState, 'outreach.prospect.hold.undo')
  },
}

const resumeCommand: CommandHandler<ProspectResumeInput, { prospectId: string; outreachState: OutreachState; undo: HoldUndo }> = {
  id: 'outreach.prospect.resume',
  isUndoable: true,
  async execute(rawInput, ctx) {
    const input = parseCommandInput(prospectResumeSchema, rawInput)
    const scope = resolveScope(ctx, rawInput)
    const em = forkEm(ctx)
    const prospect = await requirePeerProspect(requireProspectService(ctx.container), scope, input.prospectId)
    const actor = actorUserId(ctx)
    if (actor) {
      if (await isAgentPrincipal(em, scope, actor)) await throwAccessDenied('agent_not_allowed')
      const isOwner = prospect.ownerUserId === actor
      if (!isOwner && !(await userHasFeatures(ctx, actor, [PROSPECTS_MANAGER_FEATURE], scope))) {
        await throwAccessDenied('not_owner_or_manager')
      }
    } else if (ctx.systemActor !== true) {
      await throwAccessDenied('not_owner_or_manager')
    }
    if (prospect.outreachState !== 'on_hold') {
      throw new CrudHttpError(409, { error: 'outreach.errors.notOnHold', code: 'not_on_hold' })
    }
    const hold = await findLatestHold(em, scope, prospect.id)
    const before = hold ? serializeHold(hold) : null
    if (hold && !hold.resumedAt) {
      await withAtomicFlush(
        em,
        [
          () => {
            hold.resumedAt = new Date()
            hold.resumedByUserId = actor
            hold.resumeReason = input.reason ?? null
            hold.updatedAt = new Date()
          },
        ],
        { transaction: true, label: 'outreach.prospect.resume' },
      )
      await emitOutreachCrud(ctx, { action: 'updated', entity: hold, indexer: holdIndexer, resourceKind: HOLD_RESOURCE_KIND })
    }
    await setProspectOutreachState(ctx, scope, prospect.id, 'active', 'outreach.resume')
    await emitOutreachEvent(
      'outreach.prospect.resumed',
      {
        id: prospect.id,
        prospectId: prospect.id,
        holdId: hold?.id ?? null,
        actorUserId: actor,
        reason: input.reason ?? null,
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
      },
      { persistent: true, tenantId: scope.tenantId, organizationId: scope.organizationId },
    )
    return {
      prospectId: prospect.id,
      outreachState: 'active',
      undo: { ...scope, prospectId: prospect.id, before, after: hold ? serializeHold(hold) : null, previousState: 'on_hold' },
    }
  },
  buildLog: async ({ result }) => buildHoldLog(['outreach.audit.prospect.resume', 'Resume prospect outreach'], result.undo, result.prospectId),
  undo: async ({ logEntry, ctx }) => {
    const undo = extractUndoPayload<HoldUndo>(logEntry)
    if (!undo) return
    const scope = resolveUndoScope(ctx, undo)
    const em = forkEm(ctx)
    const hold = undo.before ? await findLatestHold(em, scope, undo.prospectId) : null
    if (hold && undo.before && hold.id === undo.before.id) {
      const previous = undo.before
      await withAtomicFlush(
        em,
        [
          () => {
            hold.resumedAt = previous.resumedAt ? new Date(previous.resumedAt) : null
            hold.resumedByUserId = previous.resumedByUserId
            hold.resumeReason = previous.resumeReason
            hold.updatedAt = new Date()
          },
        ],
        { transaction: true, label: 'outreach.prospect.resume.undo' },
      )
      await emitOutreachCrud(ctx, { action: 'updated', entity: hold, indexer: holdIndexer, resourceKind: HOLD_RESOURCE_KIND, undo: true })
    }
    await setProspectOutreachState(ctx, scope, undo.prospectId, undo.previousState, 'outreach.prospect.resume.undo')
  },
}

registerCommand(holdCommand)
registerCommand(resumeCommand)
