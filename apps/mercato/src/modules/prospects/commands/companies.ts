import type { FilterQuery } from '@mikro-orm/postgresql'
import { registerCommand, type CommandBus, type CommandHandler, type CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { emitCrudSideEffects, emitCrudUndoSideEffects } from '@open-mercato/shared/lib/commands/helpers'
import { withAtomicFlush } from '@open-mercato/shared/lib/commands/flush'
import { extractUndoPayload, type UndoPayload } from '@open-mercato/shared/lib/commands/undo'
import { z } from 'zod'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import type { DataEngine } from '@open-mercato/shared/lib/data/engine'
import { findOneWithDecryption, findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { Prospect, ProspectCompanyProfile, ProspectSeat } from '../data/entities'
import { RESEARCH_STATUSES } from '../data/constants'
import {
  PROSPECT_COMPANY_PROFILE_ENTITY_ID,
  PROSPECT_COMPANY_PROFILE_RESOURCE_KIND,
  WELL_KNOWN_FACT_KEYS,
  type CompanySource,
} from '../data/constants'
import {
  companyAddSchema,
  companyRemoveSchema,
  type CompanyAddInput,
  type CompanyDetailsInput,
  type CompanyRemoveInput,
} from '../data/validators'
import { emitProspectsEvent } from '../events'
import {
  buildCompanyMatchIndex,
  createCrmCompany,
  loadCrmCompanies,
  matchCompany,
  nestedCommandContext,
  updateCrmCompany,
  type CompanyMatchIndex,
} from '../lib/crm'
import { normalizeDomain } from '../lib/rules'
import { isAgentPrincipal } from '../lib/principal'
import {
  actorUserId,
  onBehalfOfUserId,
  forkEm,
  invalidateProspectsCache,
  loadProfile,
  parseCommandInput,
  resolveScope,
  resolveUndoScope,
  type ProspectsScope,
} from './shared'

export type CompanyProfileSnapshot = {
  id: string
  tenantId: string
  organizationId: string
  customerCompanyId: string
  strategyId: string
  source: CompanySource
  discoveryReason: string | null
  agentRunId: string | null
  researchStatus: string
  deleted: boolean
}

export type CompanyAddResult = {
  profileId: string
  customerCompanyId: string
  created: boolean
  companyCreated: boolean
  matchedBy: 'id' | 'domain' | 'name' | null
}

export function serializeProfile(profile: ProspectCompanyProfile): CompanyProfileSnapshot {
  return {
    id: profile.id,
    tenantId: profile.tenantId,
    organizationId: profile.organizationId,
    customerCompanyId: profile.customerCompanyId,
    strategyId: profile.strategyId,
    source: profile.source,
    discoveryReason: profile.discoveryReason ?? null,
    agentRunId: profile.agentRunId ?? null,
    researchStatus: profile.researchStatus,
    deleted: Boolean(profile.deletedAt),
  }
}

function isExistingCompanyRef(company: CompanyAddInput['company']): company is { customerCompanyId: string } {
  return typeof (company as { customerCompanyId?: unknown }).customerCompanyId === 'string'
}

async function emitProfileSideEffects(
  ctx: CommandRuntimeContext,
  profile: ProspectCompanyProfile,
  action: 'created' | 'updated' | 'deleted',
  undo: boolean,
): Promise<void> {
  const dataEngine = ctx.container.resolve('dataEngine') as DataEngine
  const identifiers = { id: profile.id, tenantId: profile.tenantId, organizationId: profile.organizationId }
  const emit = undo ? emitCrudUndoSideEffects : emitCrudSideEffects
  await emit({ dataEngine, action, entity: profile, identifiers, indexer: { entityType: PROSPECT_COMPANY_PROFILE_ENTITY_ID } })
  await invalidateProspectsCache(ctx, PROSPECT_COMPANY_PROFILE_RESOURCE_KIND, identifiers, `prospects.company.${action}`)
}

function seedFactSourceUrl(input: CompanyAddInput, details: CompanyDetailsInput): string | null {
  if (input.sourceUrl) return input.sourceUrl
  if (details.websiteUrl) return details.websiteUrl
  const domain = normalizeDomain(details.domain ?? null)
  return domain ? `https://${domain}` : null
}

async function recordSeedFacts(
  ctx: CommandRuntimeContext,
  scope: ProspectsScope,
  companyId: string,
  input: CompanyAddInput,
  details: CompanyDetailsInput,
): Promise<void> {
  const sourceUrl = seedFactSourceUrl(input, details)
  if (!sourceUrl) return
  const observedAt = new Date().toISOString().slice(0, 10)
  const entries: Array<[string, string | null]> = [
    [WELL_KNOWN_FACT_KEYS.industry, details.industry ?? null],
    [WELL_KNOWN_FACT_KEYS.headcount, details.headcount !== null && details.headcount !== undefined ? String(details.headcount) : null],
    [WELL_KNOWN_FACT_KEYS.hqCountry, details.country ? details.country.toUpperCase() : null],
  ]
  const commandBus = ctx.container.resolve('commandBus') as CommandBus
  for (const [key, value] of entries) {
    if (!value) continue
    await commandBus.execute('prospects.fact.record', {
      input: {
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
        customerCompanyId: companyId,
        strategyId: null,
        key,
        value,
        sourceUrl,
        observedAt,
        origin: 'human',
        skipIfSameValue: true,
      },
      ctx: nestedCommandContext(ctx),
    })
  }
}

export async function addCompanyToStrategy(
  ctx: CommandRuntimeContext,
  input: CompanyAddInput,
  options: { matchIndex?: CompanyMatchIndex } = {},
): Promise<CompanyAddResult> {
  const scope = resolveScope(ctx, input)
  const actor = actorUserId(ctx)
  const source: CompanySource = input.source ?? (input.agentRunId ? 'agent' : 'manual')
  const em = forkEm(ctx)

  let customerCompanyId: string
  let matchedBy: CompanyAddResult['matchedBy'] = null
  let companyCreated = false
  let details: CompanyDetailsInput | null = null
  if (isExistingCompanyRef(input.company)) {
    const found = await loadCrmCompanies(em, scope, [input.company.customerCompanyId])
    if (!found.has(input.company.customerCompanyId)) {
      throw new CrudHttpError(404, { error: 'prospects.errors.companyNotFound' })
    }
    customerCompanyId = input.company.customerCompanyId
    matchedBy = 'id'
  } else {
    details = input.company
    const index = options.matchIndex ?? (await buildCompanyMatchIndex(em, scope))
    const match = matchCompany(index, { name: details.name, domain: details.domain ?? null, websiteUrl: details.websiteUrl ?? null })
    if (match) {
      customerCompanyId = match.id
      matchedBy = match.matchedBy
      const existing = (await loadCrmCompanies(em, scope, [match.id])).get(match.id)
      const patch: { industry?: string; sizeBucket?: string } = {}
      if (existing && !existing.industry && details.industry) patch.industry = details.industry
      if (existing && existing.headcount === null && details.headcount !== null && details.headcount !== undefined) {
        patch.sizeBucket = String(details.headcount)
      }
      await updateCrmCompany(ctx, scope, match.id, patch)
    } else {
      customerCompanyId = await createCrmCompany(ctx, scope, {
        name: details.name,
        domain: normalizeDomain(details.domain ?? null) ?? normalizeDomain(details.websiteUrl ?? null),
        websiteUrl: details.websiteUrl ?? null,
        industry: details.industry ?? null,
        headcount: details.headcount ?? null,
        ownerUserId: (await isAgentPrincipal(em, scope, actor)) ? onBehalfOfUserId(ctx) : actor,
        source: `bizdev:${source}`,
      })
      companyCreated = true
      const domain = normalizeDomain(details.domain ?? null) ?? normalizeDomain(details.websiteUrl ?? null)
      if (options.matchIndex) {
        if (domain) options.matchIndex.byDomain.set(domain, { id: customerCompanyId, displayName: details.name })
        options.matchIndex.byName.set(details.name.trim().replace(/\s+/g, ' ').toLowerCase(), {
          id: customerCompanyId,
          displayName: details.name,
        })
      }
    }
  }

  const existingProfile = await loadProfile(em, scope, customerCompanyId, input.strategyId)
  let profile: ProspectCompanyProfile
  let created = false
  if (existingProfile) {
    profile = existingProfile
    const nextReason = input.discoveryReason ?? null
    const nextRun = input.agentRunId ?? null
    if ((nextReason && nextReason !== profile.discoveryReason) || (nextRun && nextRun !== profile.agentRunId)) {
      await withAtomicFlush(
        em,
        [
          () => {
            if (nextReason) profile.discoveryReason = nextReason
            if (nextRun) profile.agentRunId = nextRun
          },
        ],
        { transaction: true, label: 'prospects.company.add.update' },
      )
      await emitProfileSideEffects(ctx, profile, 'updated', false)
    }
  } else {
    profile = em.create(ProspectCompanyProfile, {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      customerCompanyId,
      strategyId: input.strategyId,
      source,
      discoveryReason: input.discoveryReason ?? null,
      agentRunId: input.agentRunId ?? null,
      researchStatus: 'pending',
      notes: input.notes ?? null,
      createdByUserId: actor,
    })
    await withAtomicFlush(em, [() => { em.persist(profile) }], { transaction: true, label: 'prospects.company.add' })
    created = true
    await emitProfileSideEffects(ctx, profile, 'created', false)
  }

  if (details && source !== 'agent') await recordSeedFacts(ctx, scope, customerCompanyId, input, details)

  if (created) {
    await emitProspectsEvent(
      'prospects.company.added',
      {
        id: profile.id,
        profileId: profile.id,
        companyId: customerCompanyId,
        strategyId: input.strategyId,
        source,
        agentRunId: profile.agentRunId ?? null,
        actorUserId: actor,
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
      },
      { persistent: true, tenantId: scope.tenantId, organizationId: scope.organizationId },
    )
  }
  return { profileId: profile.id, customerCompanyId, created, companyCreated, matchedBy }
}

async function captureProfile(ctx: CommandRuntimeContext, id: string, hints?: unknown): Promise<CompanyProfileSnapshot | null> {
  const scope = resolveScope(ctx, hints)
  const profile = await findOneWithDecryption(
    forkEm(ctx),
    ProspectCompanyProfile,
    { id, tenantId: scope.tenantId, organizationId: scope.organizationId } as FilterQuery<ProspectCompanyProfile>,
    {},
    scope,
  )
  return profile ? serializeProfile(profile) : null
}

const addCompanyCommand: CommandHandler<CompanyAddInput, CompanyAddResult> = {
  id: 'prospects.company.add',
  isUndoable: true,
  async execute(rawInput, ctx) {
    const input = parseCommandInput(companyAddSchema, rawInput)
    return addCompanyToStrategy(ctx, input)
  },
  captureAfter: async (rawInput, result, ctx) => captureProfile(ctx, result.profileId, rawInput),
  buildLog: async ({ result, snapshots }) => {
    const { translate } = await resolveTranslations()
    const after = (snapshots.after as CompanyProfileSnapshot | null | undefined) ?? null
    return {
      actionLabel: translate('prospects.audit.companyAdd', 'Add company to strategy'),
      resourceKind: PROSPECT_COMPANY_PROFILE_RESOURCE_KIND,
      resourceId: result.profileId,
      relatedResourceKind: 'customers.company',
      relatedResourceId: result.customerCompanyId,
      tenantId: after?.tenantId ?? null,
      organizationId: after?.organizationId ?? null,
      snapshotAfter: after,
      payload: { undo: { before: null, after, created: result.created } },
    }
  },
  undo: async ({ logEntry, ctx }) => {
    const payload = extractUndoPayload<UndoPayload<CompanyProfileSnapshot> & { created?: boolean }>(logEntry)
    const after = payload?.after
    if (!after || payload?.created === false) return
    const scope = resolveUndoScope(ctx, after)
    const em = forkEm(ctx)
    const profile = await findOneWithDecryption(
      em,
      ProspectCompanyProfile,
      { id: after.id, tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null } as FilterQuery<ProspectCompanyProfile>,
      {},
      scope,
    )
    if (!profile) return
    await withAtomicFlush(
      em,
      [
        () => {
          profile.deletedAt = new Date()
        },
      ],
      { transaction: true, label: 'prospects.company.add.undo' },
    )
    await emitProfileSideEffects(ctx, profile, 'deleted', true)
  },
}

type CompanyRemoveUndo = {
  profile: CompanyProfileSnapshot | null
  seatIds: string[]
  prospectIds: string[]
}

const removeCompanyCommand: CommandHandler<CompanyRemoveInput, { profileId: string; seatIds: string[]; prospectIds: string[] }> = {
  id: 'prospects.company.remove',
  isUndoable: true,
  prepare: async (rawInput, ctx) => {
    const input = parseCommandInput(companyRemoveSchema, rawInput)
    return { before: await captureProfile(ctx, input.id, rawInput) }
  },
  async execute(rawInput, ctx) {
    const input = parseCommandInput(companyRemoveSchema, rawInput)
    const scope = resolveScope(ctx, rawInput)
    const em = forkEm(ctx)
    const profile = await findOneWithDecryption(
      em,
      ProspectCompanyProfile,
      { id: input.id, tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null } as FilterQuery<ProspectCompanyProfile>,
      {},
      scope,
    )
    if (!profile) throw new CrudHttpError(404, { error: 'prospects.errors.companyNotFound' })
    const where = {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      customerCompanyId: profile.customerCompanyId,
      strategyId: profile.strategyId,
      deletedAt: null,
    }
    const seats = await findWithDecryption(em, ProspectSeat, where as FilterQuery<ProspectSeat>, {}, scope)
    const prospects = await findWithDecryption(em, Prospect, where as FilterQuery<Prospect>, {}, scope)
    await withAtomicFlush(
      em,
      [
        () => {
          const now = new Date()
          profile.deletedAt = now
          for (const seat of seats) seat.deletedAt = now
          for (const prospect of prospects) prospect.deletedAt = now
        },
      ],
      { transaction: true, label: 'prospects.company.remove' },
    )
    await emitProfileSideEffects(ctx, profile, 'deleted', false)
    return { profileId: profile.id, seatIds: seats.map((seat) => seat.id), prospectIds: prospects.map((prospect) => prospect.id) }
  },
  buildLog: async ({ result, snapshots }) => {
    const { translate } = await resolveTranslations()
    const before = (snapshots.before as CompanyProfileSnapshot | null | undefined) ?? null
    return {
      actionLabel: translate('prospects.audit.companyRemove', 'Remove company from strategy'),
      resourceKind: PROSPECT_COMPANY_PROFILE_RESOURCE_KIND,
      resourceId: result.profileId,
      tenantId: before?.tenantId ?? null,
      organizationId: before?.organizationId ?? null,
      snapshotBefore: before,
      payload: { undo: { profile: before, seatIds: result.seatIds, prospectIds: result.prospectIds } satisfies CompanyRemoveUndo },
    }
  },
  undo: async ({ logEntry, ctx }) => {
    const payload = extractUndoPayload<CompanyRemoveUndo>(logEntry)
    const snapshot = payload?.profile
    if (!snapshot) return
    const scope = resolveUndoScope(ctx, snapshot)
    const em = forkEm(ctx)
    const scoped = { tenantId: scope.tenantId, organizationId: scope.organizationId }
    const profile = await findOneWithDecryption(
      em,
      ProspectCompanyProfile,
      { ...scoped, id: snapshot.id } as FilterQuery<ProspectCompanyProfile>,
      {},
      scope,
    )
    if (!profile) return
    const seats = payload?.seatIds?.length
      ? await findWithDecryption(em, ProspectSeat, { ...scoped, id: { $in: payload.seatIds } } as FilterQuery<ProspectSeat>, {}, scope)
      : []
    const prospects = payload?.prospectIds?.length
      ? await findWithDecryption(em, Prospect, { ...scoped, id: { $in: payload.prospectIds } } as FilterQuery<Prospect>, {}, scope)
      : []
    await withAtomicFlush(
      em,
      [
        () => {
          profile.deletedAt = null
          for (const seat of seats) seat.deletedAt = null
          for (const prospect of prospects) prospect.deletedAt = null
        },
      ],
      { transaction: true, label: 'prospects.company.remove.undo' },
    )
    await emitProfileSideEffects(ctx, profile, 'created', true)
  },
}

const researchStatusSetSchema = z.object({
  tenantId: z.string().uuid().optional(),
  organizationId: z.string().uuid().optional(),
  customerCompanyId: z.string().uuid(),
  status: z.enum(RESEARCH_STATUSES),
})

type ResearchStatusSetInput = z.infer<typeof researchStatusSetSchema>

const setResearchStatusCommand: CommandHandler<ResearchStatusSetInput, { updated: number }> = {
  id: 'prospects.company.research_status.set',
  isUndoable: false,
  async execute(rawInput, ctx) {
    const input = parseCommandInput(researchStatusSetSchema, rawInput)
    const scope = resolveScope(ctx, rawInput)
    const em = forkEm(ctx)
    const profiles = await findWithDecryption(
      em,
      ProspectCompanyProfile,
      {
        customerCompanyId: input.customerCompanyId,
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
        deletedAt: null,
      } as FilterQuery<ProspectCompanyProfile>,
      {},
      scope,
    )
    const changed = profiles.filter((profile) => profile.researchStatus !== input.status)
    if (changed.length === 0) return { updated: 0 }
    const now = new Date()
    await withAtomicFlush(
      em,
      [
        () => {
          for (const profile of changed) {
            profile.researchStatus = input.status
            if (input.status === 'researched') profile.lastResearchedAt = now
          }
        },
      ],
      { transaction: true, label: 'prospects.company.research_status.set' },
    )
    for (const profile of changed) {
      await invalidateProspectsCache(
        ctx,
        PROSPECT_COMPANY_PROFILE_RESOURCE_KIND,
        { id: profile.id, tenantId: scope.tenantId, organizationId: scope.organizationId },
        'prospects.company.research_status',
      )
      await emitProspectsEvent(
        'prospects.company_profile.research_status_changed',
        {
          id: profile.id,
          customerCompanyId: input.customerCompanyId,
          status: input.status,
          tenantId: scope.tenantId,
          organizationId: scope.organizationId,
        },
        { tenantId: scope.tenantId, organizationId: scope.organizationId },
      )
    }
    return { updated: changed.length }
  },
}

registerCommand(addCompanyCommand)
registerCommand(setResearchStatusCommand)
registerCommand(removeCompanyCommand)
