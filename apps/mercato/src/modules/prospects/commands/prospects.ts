import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import { registerCommand, type CommandHandler, type CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { emitCrudSideEffects, emitCrudUndoSideEffects } from '@open-mercato/shared/lib/commands/helpers'
import { withAtomicFlush } from '@open-mercato/shared/lib/commands/flush'
import { extractUndoPayload, type UndoPayload } from '@open-mercato/shared/lib/commands/undo'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import type { DataEngine } from '@open-mercato/shared/lib/data/engine'
import { findOneWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { Prospect } from '../data/entities'
import {
  OPERATOR_REQUIRED_FEATURES,
  PROSPECTS_FEATURES,
  PROSPECT_ENTITY_ID,
  PROSPECT_RESOURCE_KIND,
  type OutreachState,
  type WarmthLevel,
} from '../data/constants'
import {
  delegateSchema,
  outreachStateSchema,
  rescoreSchema,
  takeOverSchema,
  warmthSetSchema,
  type DelegateInput,
  type OutreachStateInput,
  type RescoreInput,
  type TakeOverInput,
  type WarmthSetInput,
} from '../data/validators'
import { emitProspectsEvent } from '../events'
import { userHasFeatures } from '../lib/access'
import { loadCrmPeople, setCrmPersonOwner } from '../lib/crm'
import { rescoreAfterWrite } from '../lib/inlineRescore'
import { findProspectsForTarget, rescoreProspects, type RescoreSummary } from '../lib/rescore'
import { decideTakeOver } from '../lib/rules'
import { loadConnectionsForPeople, strongestStrengthFor } from '../lib/scoringData'
import {
  actorUserId,
  enforceProspectsOptimisticLock,
  forkEm,
  invalidateProspectsCache,
  parseCommandInput,
  requireProspect,
  resolveScope,
  resolveUndoScope,
  type ProspectsScope,
} from './shared'

export type ProspectSnapshot = {
  id: string
  tenantId: string
  organizationId: string
  customerPersonId: string
  customerCompanyId: string
  strategyId: string
  ownerUserId: string | null
  operatorUserId: string | null
  warmthLevel: WarmthLevel | null
  outreachState: OutreachState
  band: string | null
  nextAction: string | null
  weightedScore: number | null
}

export function serializeProspect(prospect: Prospect): ProspectSnapshot {
  return {
    id: prospect.id,
    tenantId: prospect.tenantId,
    organizationId: prospect.organizationId,
    customerPersonId: prospect.customerPersonId,
    customerCompanyId: prospect.customerCompanyId,
    strategyId: prospect.strategyId,
    ownerUserId: prospect.ownerUserId ?? null,
    operatorUserId: prospect.operatorUserId ?? null,
    warmthLevel: prospect.warmthLevel ?? null,
    outreachState: prospect.outreachState,
    band: prospect.band ?? null,
    nextAction: prospect.nextAction ?? null,
    weightedScore: prospect.weightedScore ?? null,
  }
}

async function captureProspect(ctx: CommandRuntimeContext, id: string, hints?: unknown): Promise<ProspectSnapshot | null> {
  const scope = resolveScope(ctx, hints)
  const prospect = await findOneWithDecryption(
    forkEm(ctx),
    Prospect,
    { id, tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null } as FilterQuery<Prospect>,
    {},
    scope,
  )
  return prospect ? serializeProspect(prospect) : null
}

async function emitProspectSideEffects(ctx: CommandRuntimeContext, prospect: Prospect, undo: boolean): Promise<void> {
  const dataEngine = ctx.container.resolve('dataEngine') as DataEngine
  const identifiers = { id: prospect.id, tenantId: prospect.tenantId, organizationId: prospect.organizationId }
  const emit = undo ? emitCrudUndoSideEffects : emitCrudSideEffects
  await emit({ dataEngine, action: 'updated', entity: prospect, identifiers, indexer: { entityType: PROSPECT_ENTITY_ID } })
  await invalidateProspectsCache(ctx, PROSPECT_RESOURCE_KIND, identifiers, 'prospects.prospect.updated')
}

async function buildProspectLog(
  labelKey: string,
  fallback: string,
  prospectId: string,
  snapshots: { before?: unknown; after?: unknown },
  context?: Record<string, unknown>,
) {
  const { translate } = await resolveTranslations()
  const before = (snapshots.before as ProspectSnapshot | null | undefined) ?? null
  const after = (snapshots.after as ProspectSnapshot | null | undefined) ?? null
  return {
    actionLabel: translate(labelKey, fallback),
    resourceKind: PROSPECT_RESOURCE_KIND,
    resourceId: prospectId,
    tenantId: after?.tenantId ?? before?.tenantId ?? null,
    organizationId: after?.organizationId ?? before?.organizationId ?? null,
    snapshotBefore: before,
    snapshotAfter: after,
    payload: { undo: { before, after } satisfies UndoPayload<ProspectSnapshot> },
    ...(context ? { context } : {}),
  }
}

async function requireOwnerOrManager(ctx: CommandRuntimeContext, scope: ProspectsScope, prospect: Prospect): Promise<void> {
  const actor = actorUserId(ctx)
  if (!actor) return
  if (prospect.ownerUserId && prospect.ownerUserId === actor) return
  if (await userHasFeatures(ctx.container, actor, [PROSPECTS_FEATURES.reassign], scope)) return
  throw new CrudHttpError(403, { error: 'prospects.errors.notOwner', code: 'not_owner' })
}

async function restoreProspect(
  ctx: CommandRuntimeContext,
  before: ProspectSnapshot,
  apply: (prospect: Prospect) => void,
  label: string,
): Promise<Prospect> {
  const scope = resolveUndoScope(ctx, before)
  const em = forkEm(ctx)
  const prospect = await requireProspect(em, scope, before.id)
  await withAtomicFlush(em, [() => apply(prospect)], { transaction: true, label })
  await emitProspectSideEffects(ctx, prospect, true)
  return prospect
}

const rescoreCommand: CommandHandler<RescoreInput, RescoreSummary> = {
  id: 'prospects.prospect.rescore',
  isUndoable: false,
  async execute(rawInput, ctx) {
    const input = parseCommandInput(rescoreSchema, rawInput)
    const scope = resolveScope(ctx, rawInput)
    const em = forkEm(ctx)
    const prospects = await findProspectsForTarget(em, scope, input)
    return rescoreProspects({
      container: ctx.container,
      em,
      scope,
      prospects,
      strategyVersionId: input.strategyVersionId ?? null,
    })
  },
}

const setWarmthCommand: CommandHandler<WarmthSetInput, { prospectId: string; warmthLevel: WarmthLevel | null }> = {
  id: 'prospects.prospect.set_warmth',
  isUndoable: true,
  prepare: async (rawInput, ctx) => {
    const input = parseCommandInput(warmthSetSchema, rawInput)
    return { before: await captureProspect(ctx, input.id, rawInput) }
  },
  async execute(rawInput, ctx) {
    const input = parseCommandInput(warmthSetSchema, rawInput)
    const scope = resolveScope(ctx, rawInput)
    const em = forkEm(ctx)
    const prospect = await requireProspect(em, scope, input.id)
    await enforceProspectsOptimisticLock(ctx, prospect, PROSPECT_RESOURCE_KIND)
    await requireOwnerOrManager(ctx, scope, prospect)
    await withAtomicFlush(
      em,
      [
        () => {
          prospect.warmthLevel = input.warmthLevel
        },
      ],
      { transaction: true, label: 'prospects.prospect.set_warmth' },
    )
    await emitProspectSideEffects(ctx, prospect, false)
    await emitProspectsEvent(
      'prospects.prospect.warmth_set',
      {
        id: prospect.id,
        prospectId: prospect.id,
        warmthLevel: input.warmthLevel,
        actorUserId: actorUserId(ctx),
        tenantId: prospect.tenantId,
        organizationId: prospect.organizationId,
      },
      { persistent: true, tenantId: prospect.tenantId, organizationId: prospect.organizationId },
    )
    await rescoreAfterWrite(ctx, scope, { prospectIds: [prospect.id] })
    return { prospectId: prospect.id, warmthLevel: input.warmthLevel }
  },
  captureAfter: async (rawInput, result, ctx) => captureProspect(ctx, result.prospectId, rawInput),
  buildLog: async ({ result, snapshots }) =>
    buildProspectLog('prospects.audit.setWarmth', 'Set warmth ladder', result.prospectId, snapshots),
  undo: async ({ logEntry, ctx }) => {
    const payload = extractUndoPayload<UndoPayload<ProspectSnapshot>>(logEntry)
    if (!payload?.before || !payload.after) return
    const before = payload.before
    const prospect = await restoreProspect(ctx, before, (target) => {
      target.warmthLevel = before.warmthLevel
    }, 'prospects.prospect.set_warmth.undo')
    await rescoreAfterWrite(ctx, resolveUndoScope(ctx, before), { prospectIds: [prospect.id] })
  },
}

const takeOverCommand: CommandHandler<TakeOverInput, { prospectId: string; ownerUserId: string; mode: string }> = {
  id: 'prospects.prospect.take_over',
  isUndoable: true,
  prepare: async (rawInput, ctx) => {
    const input = parseCommandInput(takeOverSchema, rawInput)
    return { before: await captureProspect(ctx, input.id, rawInput) }
  },
  async execute(rawInput, ctx) {
    const input = parseCommandInput(takeOverSchema, rawInput)
    const scope = resolveScope(ctx, rawInput)
    const actor = actorUserId(ctx)
    if (!actor) throw new CrudHttpError(401, { error: 'prospects.errors.unauthorized' })
    const em = forkEm(ctx)
    const prospect = await requireProspect(em, scope, input.id)
    await enforceProspectsOptimisticLock(ctx, prospect, PROSPECT_RESOURCE_KIND)
    const person = (await loadCrmPeople(em, scope, [prospect.customerPersonId])).get(prospect.customerPersonId)
    if (!person) throw new CrudHttpError(404, { error: 'prospects.errors.personNotFound' })
    const currentOwner = person.ownerUserId ?? prospect.ownerUserId ?? null
    const canReassign = await userHasFeatures(ctx.container, actor, [PROSPECTS_FEATURES.reassign], scope)
    const targetOwner = input.ownerUserId ?? actor
    if (targetOwner !== actor && !canReassign) {
      throw new CrudHttpError(403, { error: 'prospects.errors.reassignForbidden', code: 'reassign_forbidden' })
    }
    if (currentOwner === targetOwner) {
      throw new CrudHttpError(422, { error: 'prospects.errors.alreadyOwner', code: 'already_owner' })
    }
    const connections = await loadConnectionsForPeople(em, scope, [prospect.customerPersonId])
    const decision = decideTakeOver({
      callerUserId: actor,
      ownerUserId: currentOwner,
      targetUserId: targetOwner,
      callerStrength: strongestStrengthFor(connections, actor, prospect.customerPersonId),
      ownerStrength: strongestStrengthFor(connections, currentOwner, prospect.customerPersonId),
      canReassign,
    })
    if (!decision.allowed) {
      throw new CrudHttpError(403, { error: 'prospects.errors.notWarmer', code: decision.reason })
    }
    await setCrmPersonOwner(ctx, scope, prospect.customerPersonId, targetOwner)
    await withAtomicFlush(
      em,
      [
        () => {
          prospect.ownerUserId = targetOwner
        },
      ],
      { transaction: true, label: 'prospects.prospect.take_over' },
    )
    await emitProspectSideEffects(ctx, prospect, false)
    await emitProspectsEvent(
      'prospects.prospect.owner_changed',
      {
        id: prospect.id,
        prospectId: prospect.id,
        personId: prospect.customerPersonId,
        previousOwnerUserId: currentOwner,
        ownerUserId: targetOwner,
        actorUserId: actor,
        mode: decision.mode,
        reason: input.reason,
        tenantId: prospect.tenantId,
        organizationId: prospect.organizationId,
      },
      { persistent: true, tenantId: prospect.tenantId, organizationId: prospect.organizationId },
    )
    await rescoreAfterWrite(ctx, scope, { customerPersonId: prospect.customerPersonId })
    return { prospectId: prospect.id, ownerUserId: targetOwner, mode: decision.mode }
  },
  captureAfter: async (rawInput, result, ctx) => captureProspect(ctx, result.prospectId, rawInput),
  buildLog: async ({ input, result, snapshots }) =>
    buildProspectLog('prospects.audit.takeOver', 'Take over prospect', result.prospectId, snapshots, {
      reason: input.reason,
      mode: result.mode,
    }),
  undo: async ({ logEntry, ctx }) => {
    const payload = extractUndoPayload<UndoPayload<ProspectSnapshot>>(logEntry)
    const before = payload?.before
    if (!before || !payload?.after) return
    const scope = resolveUndoScope(ctx, before)
    if (before.ownerUserId) await setCrmPersonOwner(ctx, scope, before.customerPersonId, before.ownerUserId)
    const prospect = await restoreProspect(ctx, before, (target) => {
      target.ownerUserId = before.ownerUserId
    }, 'prospects.prospect.take_over.undo')
    await rescoreAfterWrite(ctx, scope, { customerPersonId: prospect.customerPersonId })
  },
}

const delegateCommand: CommandHandler<DelegateInput, { prospectId: string; operatorUserId: string | null }> = {
  id: 'prospects.prospect.delegate',
  isUndoable: true,
  prepare: async (rawInput, ctx) => {
    const input = parseCommandInput(delegateSchema, rawInput)
    return { before: await captureProspect(ctx, input.id, rawInput) }
  },
  async execute(rawInput, ctx) {
    const input = parseCommandInput(delegateSchema, rawInput)
    const scope = resolveScope(ctx, rawInput)
    const em = forkEm(ctx)
    const prospect = await requireProspect(em, scope, input.id)
    await enforceProspectsOptimisticLock(ctx, prospect, PROSPECT_RESOURCE_KIND)
    await requireOwnerOrManager(ctx, scope, prospect)
    if (input.operatorUserId) {
      const isOperator = await userHasFeatures(ctx.container, input.operatorUserId, OPERATOR_REQUIRED_FEATURES, scope)
      if (!isOperator) {
        throw new CrudHttpError(422, {
          error: 'prospects.errors.notOperator',
          code: 'not_operator',
          fieldErrors: { operatorUserId: 'prospects.errors.notOperator' },
        })
      }
    }
    const previousOperator = prospect.operatorUserId ?? null
    await withAtomicFlush(
      em,
      [
        () => {
          prospect.operatorUserId = input.operatorUserId
        },
      ],
      { transaction: true, label: 'prospects.prospect.delegate' },
    )
    await emitProspectSideEffects(ctx, prospect, false)
    await emitProspectsEvent(
      'prospects.prospect.operator_changed',
      {
        id: prospect.id,
        prospectId: prospect.id,
        previousOperatorUserId: previousOperator,
        operatorUserId: input.operatorUserId,
        ownerUserId: prospect.ownerUserId ?? null,
        actorUserId: actorUserId(ctx),
        tenantId: prospect.tenantId,
        organizationId: prospect.organizationId,
      },
      { persistent: true, tenantId: prospect.tenantId, organizationId: prospect.organizationId },
    )
    return { prospectId: prospect.id, operatorUserId: input.operatorUserId }
  },
  captureAfter: async (rawInput, result, ctx) => captureProspect(ctx, result.prospectId, rawInput),
  buildLog: async ({ result, snapshots }) =>
    buildProspectLog('prospects.audit.delegate', 'Delegate prospect', result.prospectId, snapshots),
  undo: async ({ logEntry, ctx }) => {
    const payload = extractUndoPayload<UndoPayload<ProspectSnapshot>>(logEntry)
    const before = payload?.before
    if (!before || !payload?.after) return
    await restoreProspect(ctx, before, (target) => {
      target.operatorUserId = before.operatorUserId
    }, 'prospects.prospect.delegate.undo')
  },
}

const setOutreachStateCommand: CommandHandler<OutreachStateInput, { prospectId: string; outreachState: OutreachState }> = {
  id: 'prospects.prospect.set_outreach_state',
  isUndoable: true,
  prepare: async (rawInput, ctx) => {
    const input = parseCommandInput(outreachStateSchema, rawInput)
    return { before: await captureProspect(ctx, input.id, rawInput) }
  },
  async execute(rawInput, ctx) {
    const input = parseCommandInput(outreachStateSchema, rawInput)
    const scope = resolveScope(ctx, rawInput)
    const em = forkEm(ctx)
    const prospect = await requireProspect(em, scope, input.id)
    const previous = prospect.outreachState
    if (previous !== input.outreachState) {
      await withAtomicFlush(
        em,
        [
          () => {
            prospect.outreachState = input.outreachState
          },
        ],
        { transaction: true, label: 'prospects.prospect.set_outreach_state' },
      )
      await emitProspectSideEffects(ctx, prospect, false)
      await emitProspectsEvent(
        'prospects.prospect.outreach_state_changed',
        {
          id: prospect.id,
          prospectId: prospect.id,
          previousState: previous,
          outreachState: input.outreachState,
          reason: input.reason ?? null,
          tenantId: prospect.tenantId,
          organizationId: prospect.organizationId,
        },
        { persistent: true, tenantId: prospect.tenantId, organizationId: prospect.organizationId },
      )
      await rescoreAfterWrite(ctx, scope, { prospectIds: [prospect.id] })
    }
    return { prospectId: prospect.id, outreachState: input.outreachState }
  },
  captureAfter: async (rawInput, result, ctx) => captureProspect(ctx, result.prospectId, rawInput),
  buildLog: async ({ result, snapshots }) =>
    buildProspectLog('prospects.audit.outreachState', 'Change outreach state', result.prospectId, snapshots),
  undo: async ({ logEntry, ctx }) => {
    const payload = extractUndoPayload<UndoPayload<ProspectSnapshot>>(logEntry)
    const before = payload?.before
    if (!before || !payload?.after) return
    const prospect = await restoreProspect(ctx, before, (target) => {
      target.outreachState = before.outreachState
    }, 'prospects.prospect.set_outreach_state.undo')
    await rescoreAfterWrite(ctx, resolveUndoScope(ctx, before), { prospectIds: [prospect.id] })
  },
}

export async function ensureProspectRow(params: {
  em: EntityManager
  scope: ProspectsScope
  customerPersonId: string
  customerCompanyId: string
  strategyId: string
  ownerUserId: string | null
}): Promise<{ prospect: Prospect; created: boolean }> {
  const { em, scope } = params
  const existing = await findOneWithDecryption(
    em,
    Prospect,
    {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      customerPersonId: params.customerPersonId,
      strategyId: params.strategyId,
      deletedAt: null,
    } as FilterQuery<Prospect>,
    {},
    scope,
  )
  if (existing) {
    if (existing.customerCompanyId !== params.customerCompanyId) {
      existing.customerCompanyId = params.customerCompanyId
      await em.flush()
    }
    return { prospect: existing, created: false }
  }
  const prospect = em.create(Prospect, {
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    customerPersonId: params.customerPersonId,
    customerCompanyId: params.customerCompanyId,
    strategyId: params.strategyId,
    ownerUserId: params.ownerUserId,
    outreachState: 'active',
  })
  em.persist(prospect)
  await em.flush()
  return { prospect, created: true }
}

registerCommand(rescoreCommand)
registerCommand(setWarmthCommand)
registerCommand(takeOverCommand)
registerCommand(delegateCommand)
registerCommand(setOutreachStateCommand)
