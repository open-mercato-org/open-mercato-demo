import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import { registerCommand, type CommandHandler, type CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { emitCrudSideEffects, emitCrudUndoSideEffects } from '@open-mercato/shared/lib/commands/helpers'
import { withAtomicFlush } from '@open-mercato/shared/lib/commands/flush'
import { extractUndoPayload } from '@open-mercato/shared/lib/commands/undo'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import type { DataEngine } from '@open-mercato/shared/lib/data/engine'
import { findOneWithDecryption, findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { ProspectCompanyFact, ProspectCompanyProfile } from '../data/entities'
import {
  DEFAULT_CONFIDENCE_THRESHOLD,
  PROSPECT_COMPANY_FACT_ENTITY_ID,
  PROSPECT_FACT_RESOURCE_KIND,
  WELL_KNOWN_FACT_KEYS,
  type FactStatus,
  type RecordOrigin,
} from '../data/constants'
import {
  factConfirmSchema,
  factRecordSchema,
  factRejectSchema,
  type FactConfirmInput,
  type FactRecordInput,
  type FactRejectInput,
} from '../data/validators'
import { emitProspectsEvent } from '../events'
import { loadCrmCompanies, updateCrmCompany } from '../lib/crm'
import { rescoreAfterWrite } from '../lib/inlineRescore'
import { createPlaybookGateway } from '../lib/playbooks'
import { isAgentPrincipal } from '../lib/principal'
import { parseHeadcount, resolveFactStatus } from '../lib/rules'
import {
  actorUserId,
  enforceProspectsOptimisticLock,
  forkEm,
  invalidateProspectsCache,
  parseCommandInput,
  requireFact,
  resolveScope,
  resolveUndoScope,
  toIso,
  type ProspectsScope,
} from './shared'

export type FactSnapshot = {
  id: string
  tenantId: string
  organizationId: string
  customerCompanyId: string
  strategyId: string | null
  key: string
  value: string
  sourceUrl: string
  observedAt: string
  confidence: number | null
  status: FactStatus
  origin: RecordOrigin
  confirmedByUserId: string | null
  confirmedAt: string | null
  rejectedReason: string | null
  deleted: boolean
}

type FactUndoPayload = {
  before: FactSnapshot | null
  after: FactSnapshot | null
  supersededIds: string[]
}

export type FactRecordResult = {
  factId: string
  status: FactStatus
  customerCompanyId: string
  supersededIds: string[]
  unchanged: boolean
}

export function serializeFact(fact: ProspectCompanyFact): FactSnapshot {
  return {
    id: fact.id,
    tenantId: fact.tenantId,
    organizationId: fact.organizationId,
    customerCompanyId: fact.customerCompanyId,
    strategyId: fact.strategyId ?? null,
    key: fact.key,
    value: fact.value,
    sourceUrl: fact.sourceUrl,
    observedAt: String(fact.observedAt),
    confidence: fact.confidence ?? null,
    status: fact.status,
    origin: fact.origin,
    confirmedByUserId: fact.confirmedByUserId ?? null,
    confirmedAt: toIso(fact.confirmedAt),
    rejectedReason: fact.rejectedReason ?? null,
    deleted: Boolean(fact.deletedAt),
  }
}

const CRM_INDUSTRY_MAX_LENGTH = 150

function normalizeFactValue(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase()
}

async function resolveConfidenceThreshold(
  ctx: CommandRuntimeContext,
  em: EntityManager,
  scope: ProspectsScope,
  companyId: string,
  strategyId: string | null,
): Promise<number> {
  const gateway = createPlaybookGateway(ctx.container, scope)
  let candidate = strategyId
  if (!candidate) {
    const profile = await findOneWithDecryption(
      em,
      ProspectCompanyProfile,
      { tenantId: scope.tenantId, organizationId: scope.organizationId, customerCompanyId: companyId, deletedAt: null } as FilterQuery<ProspectCompanyProfile>,
      { orderBy: { createdAt: 'desc' } },
      scope,
    )
    candidate = profile?.strategyId ?? null
  }
  if (!candidate) return DEFAULT_CONFIDENCE_THRESHOLD
  const version = await gateway.getCurrentVersion(candidate)
  return version?.confidenceThreshold ?? DEFAULT_CONFIDENCE_THRESHOLD
}

async function loadActiveFactsForKey(
  em: EntityManager,
  scope: ProspectsScope,
  companyId: string,
  key: string,
): Promise<ProspectCompanyFact[]> {
  return findWithDecryption(
    em,
    ProspectCompanyFact,
    {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      customerCompanyId: companyId,
      key,
      status: { $in: ['confirmed', 'likely'] },
      deletedAt: null,
    } as FilterQuery<ProspectCompanyFact>,
    {},
    scope,
  )
}

async function mirrorFactToCrm(ctx: CommandRuntimeContext, em: EntityManager, scope: ProspectsScope, fact: ProspectCompanyFact) {
  if (fact.status !== 'confirmed') return
  if (fact.key !== WELL_KNOWN_FACT_KEYS.industry && fact.key !== WELL_KNOWN_FACT_KEYS.headcount) return
  const company = (await loadCrmCompanies(em, scope, [fact.customerCompanyId])).get(fact.customerCompanyId)
  if (!company) return
  if (fact.key === WELL_KNOWN_FACT_KEYS.industry && !company.industry && fact.value.length <= CRM_INDUSTRY_MAX_LENGTH) {
    await updateCrmCompany(ctx, scope, company.id, { industry: fact.value })
  }
  if (fact.key === WELL_KNOWN_FACT_KEYS.headcount && company.headcount === null) {
    const headcount = parseHeadcount(fact.value)
    if (headcount !== null) await updateCrmCompany(ctx, scope, company.id, { sizeBucket: String(headcount) })
  }
}

async function emitFactSideEffects(
  ctx: CommandRuntimeContext,
  fact: ProspectCompanyFact,
  action: 'created' | 'updated' | 'deleted',
  undo: boolean,
): Promise<void> {
  const dataEngine = ctx.container.resolve('dataEngine') as DataEngine
  const identifiers = { id: fact.id, tenantId: fact.tenantId, organizationId: fact.organizationId }
  const emit = undo ? emitCrudUndoSideEffects : emitCrudSideEffects
  await emit({ dataEngine, action, entity: fact, identifiers, indexer: { entityType: PROSPECT_COMPANY_FACT_ENTITY_ID } })
  await invalidateProspectsCache(ctx, PROSPECT_FACT_RESOURCE_KIND, identifiers, `prospects.fact.${action}`)
}

async function emitFactEvent(
  eventId: 'prospects.fact.recorded' | 'prospects.fact.confirmed' | 'prospects.fact.rejected',
  fact: ProspectCompanyFact,
  extra: Record<string, unknown> = {},
): Promise<void> {
  await emitProspectsEvent(
    eventId,
    {
      id: fact.id,
      factId: fact.id,
      companyId: fact.customerCompanyId,
      strategyId: fact.strategyId ?? null,
      key: fact.key,
      status: fact.status,
      origin: fact.origin,
      agentRunId: fact.agentRunId ?? null,
      tenantId: fact.tenantId,
      organizationId: fact.organizationId,
      ...extra,
    },
    { persistent: true, tenantId: fact.tenantId, organizationId: fact.organizationId },
  )
}

async function captureFact(ctx: CommandRuntimeContext, id: string, hints?: unknown): Promise<FactSnapshot | null> {
  const scope = resolveScope(ctx, hints)
  const fact = await findOneWithDecryption(
    forkEm(ctx),
    ProspectCompanyFact,
    { id, tenantId: scope.tenantId, organizationId: scope.organizationId } as FilterQuery<ProspectCompanyFact>,
    {},
    scope,
  )
  return fact ? serializeFact(fact) : null
}

async function buildFactLog(
  labelKey: string,
  fallback: string,
  factId: string,
  snapshots: { before?: unknown; after?: unknown },
  supersededIds: string[],
) {
  const { translate } = await resolveTranslations()
  const before = (snapshots.before as FactSnapshot | null | undefined) ?? null
  const after = (snapshots.after as FactSnapshot | null | undefined) ?? null
  return {
    actionLabel: translate(labelKey, fallback),
    resourceKind: PROSPECT_FACT_RESOURCE_KIND,
    resourceId: factId,
    parentResourceKind: 'customers.company',
    parentResourceId: after?.customerCompanyId ?? before?.customerCompanyId ?? null,
    tenantId: after?.tenantId ?? before?.tenantId ?? null,
    organizationId: after?.organizationId ?? before?.organizationId ?? null,
    snapshotBefore: before,
    snapshotAfter: after,
    payload: { undo: { before, after, supersededIds } satisfies FactUndoPayload },
  }
}

async function restoreSuperseded(em: EntityManager, scope: ProspectsScope, ids: string[]): Promise<ProspectCompanyFact[]> {
  if (ids.length === 0) return []
  return findWithDecryption(
    em,
    ProspectCompanyFact,
    { tenantId: scope.tenantId, organizationId: scope.organizationId, id: { $in: ids } } as FilterQuery<ProspectCompanyFact>,
    {},
    scope,
  )
}

const recordFactCommand: CommandHandler<FactRecordInput, FactRecordResult> = {
  id: 'prospects.fact.record',
  isUndoable: true,
  async execute(rawInput, ctx) {
    const input = parseCommandInput(factRecordSchema, rawInput)
    const scope = resolveScope(ctx, rawInput)
    const actor = actorUserId(ctx)
    const em = forkEm(ctx)
    const company = (await loadCrmCompanies(em, scope, [input.customerCompanyId])).get(input.customerCompanyId)
    if (!company) throw new CrudHttpError(404, { error: 'prospects.errors.companyNotFound' })
    const actorIsAgent = await isAgentPrincipal(em, scope, actor)
    const origin: RecordOrigin = actorIsAgent || input.agentRunId ? 'agent' : input.origin ?? 'human'
    const threshold = await resolveConfidenceThreshold(ctx, em, scope, input.customerCompanyId, input.strategyId ?? null)
    const status = resolveFactStatus({ origin, confidence: input.confidence ?? null, confidenceThreshold: threshold })
    const active = await loadActiveFactsForKey(em, scope, input.customerCompanyId, input.key)
    if (input.skipIfSameValue) {
      const same = active.find((fact) => fact.status === 'confirmed' && normalizeFactValue(fact.value) === normalizeFactValue(input.value))
      if (same) {
        return { factId: same.id, status: same.status, customerCompanyId: same.customerCompanyId, supersededIds: [], unchanged: true }
      }
    }
    const superseded = active.filter((fact) => status === 'confirmed' || fact.status === 'likely')
    const fact = em.create(ProspectCompanyFact, {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      customerCompanyId: input.customerCompanyId,
      strategyId: input.strategyId ?? null,
      key: input.key,
      value: input.value,
      sourceUrl: input.sourceUrl,
      observedAt: input.observedAt,
      confidence: origin === 'human' ? input.confidence ?? 1 : input.confidence ?? null,
      status,
      origin,
      agentRunId: input.agentRunId ?? null,
      recordedByUserId: actor,
      confirmedByUserId: status === 'confirmed' && origin === 'human' ? actor : null,
      confirmedAt: status === 'confirmed' ? new Date() : null,
    })
    await withAtomicFlush(
      em,
      [
        () => {
          em.persist(fact)
        },
        () => {
          const now = new Date()
          for (const previous of superseded) {
            previous.deletedAt = now
            previous.supersededByFactId = fact.id
          }
        },
      ],
      { transaction: true, label: 'prospects.fact.record' },
    )
    await emitFactSideEffects(ctx, fact, 'created', false)
    for (const previous of superseded) await emitFactSideEffects(ctx, previous, 'deleted', false)
    await mirrorFactToCrm(ctx, em, scope, fact)
    await emitFactEvent('prospects.fact.recorded', fact, { supersededIds: superseded.map((entry) => entry.id) })
    if (status === 'confirmed') {
      await emitFactEvent('prospects.fact.confirmed', fact, { via: 'record' })
      await rescoreAfterWrite(ctx, scope, { customerCompanyId: fact.customerCompanyId })
    }
    return {
      factId: fact.id,
      status,
      customerCompanyId: fact.customerCompanyId,
      supersededIds: superseded.map((entry) => entry.id),
      unchanged: false,
    }
  },
  captureAfter: async (rawInput, result, ctx) => captureFact(ctx, result.factId, rawInput),
  buildLog: async ({ result, snapshots }) => {
    if (result.unchanged) return { skipLog: true }
    return buildFactLog('prospects.audit.factRecord', 'Record company fact', result.factId, { after: snapshots.after }, result.supersededIds)
  },
  undo: async ({ logEntry, ctx }) => {
    const payload = extractUndoPayload<FactUndoPayload>(logEntry)
    const after = payload?.after
    if (!after) return
    const scope = resolveUndoScope(ctx, after)
    const em = forkEm(ctx)
    const fact = await requireFact(em, scope, after.id)
    const restored = await restoreSuperseded(em, scope, payload?.supersededIds ?? [])
    await withAtomicFlush(
      em,
      [
        () => {
          fact.deletedAt = new Date()
          for (const previous of restored) {
            previous.deletedAt = null
            previous.supersededByFactId = null
          }
        },
      ],
      { transaction: true, label: 'prospects.fact.record.undo' },
    )
    await emitFactSideEffects(ctx, fact, 'deleted', true)
    for (const previous of restored) await emitFactSideEffects(ctx, previous, 'updated', true)
    await rescoreAfterWrite(ctx, scope, { customerCompanyId: fact.customerCompanyId })
  },
}

const confirmFactCommand: CommandHandler<FactConfirmInput, { factId: string; customerCompanyId: string; supersededIds: string[] }> = {
  id: 'prospects.fact.confirm',
  isUndoable: true,
  prepare: async (rawInput, ctx) => {
    const input = parseCommandInput(factConfirmSchema, rawInput)
    return { before: await captureFact(ctx, input.id, rawInput) }
  },
  async execute(rawInput, ctx) {
    const input = parseCommandInput(factConfirmSchema, rawInput)
    const scope = resolveScope(ctx, rawInput)
    const em = forkEm(ctx)
    const fact = await requireFact(em, scope, input.id)
    await enforceProspectsOptimisticLock(ctx, fact, PROSPECT_FACT_RESOURCE_KIND)
    if (fact.status !== 'likely') {
      throw new CrudHttpError(422, { error: 'prospects.errors.factNotLikely', code: 'invalid_status' })
    }
    const others = (await loadActiveFactsForKey(em, scope, fact.customerCompanyId, fact.key)).filter((entry) => entry.id !== fact.id)
    await withAtomicFlush(
      em,
      [
        () => {
          if (input.value !== undefined) fact.value = input.value
          if (input.sourceUrl !== undefined) fact.sourceUrl = input.sourceUrl
          if (input.observedAt !== undefined) fact.observedAt = input.observedAt
          fact.status = 'confirmed'
          fact.confirmedByUserId = actorUserId(ctx)
          fact.confirmedAt = new Date()
          const now = new Date()
          for (const previous of others) {
            previous.deletedAt = now
            previous.supersededByFactId = fact.id
          }
        },
      ],
      { transaction: true, label: 'prospects.fact.confirm' },
    )
    await emitFactSideEffects(ctx, fact, 'updated', false)
    for (const previous of others) await emitFactSideEffects(ctx, previous, 'deleted', false)
    await mirrorFactToCrm(ctx, em, scope, fact)
    await emitFactEvent('prospects.fact.confirmed', fact, { via: 'confirm', actorUserId: actorUserId(ctx) })
    await rescoreAfterWrite(ctx, scope, { customerCompanyId: fact.customerCompanyId })
    return { factId: fact.id, customerCompanyId: fact.customerCompanyId, supersededIds: others.map((entry) => entry.id) }
  },
  captureAfter: async (rawInput, result, ctx) => captureFact(ctx, result.factId, rawInput),
  buildLog: async ({ result, snapshots }) =>
    buildFactLog('prospects.audit.factConfirm', 'Confirm company fact', result.factId, snapshots, result.supersededIds),
  undo: async ({ logEntry, ctx }) => {
    const payload = extractUndoPayload<FactUndoPayload>(logEntry)
    const before = payload?.before
    if (!before) return
    const scope = resolveUndoScope(ctx, before)
    const em = forkEm(ctx)
    const fact = await requireFact(em, scope, before.id)
    const restored = await restoreSuperseded(em, scope, payload?.supersededIds ?? [])
    await withAtomicFlush(
      em,
      [
        () => {
          fact.value = before.value
          fact.sourceUrl = before.sourceUrl
          fact.observedAt = before.observedAt
          fact.status = before.status
          fact.confirmedByUserId = before.confirmedByUserId
          fact.confirmedAt = before.confirmedAt ? new Date(before.confirmedAt) : null
          for (const previous of restored) {
            previous.deletedAt = null
            previous.supersededByFactId = null
          }
        },
      ],
      { transaction: true, label: 'prospects.fact.confirm.undo' },
    )
    await emitFactSideEffects(ctx, fact, 'updated', true)
    await rescoreAfterWrite(ctx, scope, { customerCompanyId: fact.customerCompanyId })
  },
}

const rejectFactCommand: CommandHandler<FactRejectInput, { factId: string; customerCompanyId: string }> = {
  id: 'prospects.fact.reject',
  isUndoable: true,
  prepare: async (rawInput, ctx) => {
    const input = parseCommandInput(factRejectSchema, rawInput)
    return { before: await captureFact(ctx, input.id, rawInput) }
  },
  async execute(rawInput, ctx) {
    const input = parseCommandInput(factRejectSchema, rawInput)
    const scope = resolveScope(ctx, rawInput)
    const em = forkEm(ctx)
    const fact = await requireFact(em, scope, input.id)
    await enforceProspectsOptimisticLock(ctx, fact, PROSPECT_FACT_RESOURCE_KIND)
    if (fact.status === 'rejected') {
      throw new CrudHttpError(422, { error: 'prospects.errors.factAlreadyRejected', code: 'invalid_status' })
    }
    const wasConfirmed = fact.status === 'confirmed'
    await withAtomicFlush(
      em,
      [
        () => {
          fact.status = 'rejected'
          fact.rejectedReason = input.reason ?? null
          fact.rejectedByUserId = actorUserId(ctx)
          fact.rejectedAt = new Date()
        },
      ],
      { transaction: true, label: 'prospects.fact.reject' },
    )
    await emitFactSideEffects(ctx, fact, 'updated', false)
    await emitFactEvent('prospects.fact.rejected', fact, { wasConfirmed, actorUserId: actorUserId(ctx) })
    await rescoreAfterWrite(ctx, scope, { customerCompanyId: fact.customerCompanyId })
    return { factId: fact.id, customerCompanyId: fact.customerCompanyId }
  },
  captureAfter: async (rawInput, result, ctx) => captureFact(ctx, result.factId, rawInput),
  buildLog: async ({ result, snapshots }) =>
    buildFactLog('prospects.audit.factReject', 'Reject company fact', result.factId, snapshots, []),
  undo: async ({ logEntry, ctx }) => {
    const payload = extractUndoPayload<FactUndoPayload>(logEntry)
    const before = payload?.before
    if (!before) return
    const scope = resolveUndoScope(ctx, before)
    const em = forkEm(ctx)
    const fact = await requireFact(em, scope, before.id)
    await withAtomicFlush(
      em,
      [
        () => {
          fact.status = before.status
          fact.rejectedReason = before.rejectedReason
          fact.rejectedByUserId = null
          fact.rejectedAt = null
        },
      ],
      { transaction: true, label: 'prospects.fact.reject.undo' },
    )
    await emitFactSideEffects(ctx, fact, 'updated', true)
    await rescoreAfterWrite(ctx, scope, { customerCompanyId: fact.customerCompanyId })
  },
}

registerCommand(recordFactCommand)
registerCommand(confirmFactCommand)
registerCommand(rejectFactCommand)
