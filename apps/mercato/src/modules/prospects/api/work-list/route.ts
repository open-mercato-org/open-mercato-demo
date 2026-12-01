import { NextResponse } from 'next/server'
import { z } from 'zod'
import { QueryOrder } from '@mikro-orm/core'
import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { applyResponseEnrichers } from '@open-mercato/shared/lib/crud/enricher-runner'
import { Prospect, ProspectCompanyFact, ProspectSeat } from '../../data/entities'
import { PROSPECTS_FEATURES, PROSPECT_ENRICHER_TARGET } from '../../data/constants'
import { workListQuerySchema, type WorkListQuery } from '../../data/validators'
import { userHasFeatures } from '../../lib/access'
import { loadCrmCompanies, loadCrmPeople } from '../../lib/crm'
import { toDateOnly, toIsoString } from '../../lib/format'
import { resolveProspectsRouteContext, toProspectsErrorResponse } from '../../lib/routeContext'
import { prospectsErrorSchema, prospectsTag } from '../openapi'

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['prospects.view'] },
}

type Scope = { tenantId: string; organizationId: string }

type RbacLike = {
  getGrantedFeatures?: (userId: string, scope: { tenantId: string | null; organizationId: string | null }) => Promise<string[]>
}

const LIVE_PERSON_SCAN_LIMIT = 5000

async function livePersonIds(em: EntityManager, scope: Scope, where: Record<string, unknown>): Promise<string[]> {
  const candidates = await findWithDecryption(
    em,
    Prospect,
    where as FilterQuery<Prospect>,
    { fields: ['id', 'customerPersonId'], limit: LIVE_PERSON_SCAN_LIMIT },
    scope,
  )
  const personIds = Array.from(new Set(candidates.map((prospect) => prospect.customerPersonId)))
  const people = await loadCrmPeople(em, scope, personIds)
  return personIds.filter((personId) => people.has(personId))
}

function visibilityWhere(userId: string, showAll: boolean): Record<string, unknown> {
  if (showAll) return {}
  return { $or: [{ ownerUserId: userId }, { operatorUserId: userId }] }
}

async function listProspectRows(
  em: EntityManager,
  scope: Scope,
  userId: string,
  query: WorkListQuery,
  showAll: boolean,
) {
  const where: Record<string, unknown> = {
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    deletedAt: null,
    ...visibilityWhere(userId, showAll),
  }
  if (query.tab === 'on_hold') where.outreachState = 'on_hold'
  else if (query.state) where.outreachState = query.state
  else where.outreachState = { $nin: ['on_hold', 'converted'] }
  if (query.band) where.band = query.band
  if (query.strategyId) where.strategyId = query.strategyId
  where.customerPersonId = { $in: await livePersonIds(em, scope, where) }
  const total = await em.count(Prospect, where as FilterQuery<Prospect>)
  const prospects = await findWithDecryption(
    em,
    Prospect,
    where as FilterQuery<Prospect>,
    {
      orderBy: { weightedScore: QueryOrder.DESC_NULLS_LAST, updatedAt: QueryOrder.DESC },
      limit: query.pageSize,
      offset: (query.page - 1) * query.pageSize,
    },
    scope,
  )
  const [people, companies, seats] = await Promise.all([
    loadCrmPeople(em, scope, prospects.map((prospect) => prospect.customerPersonId)),
    loadCrmCompanies(em, scope, prospects.map((prospect) => prospect.customerCompanyId)),
    prospects.length
      ? findWithDecryption(
          em,
          ProspectSeat,
          {
            tenantId: scope.tenantId,
            organizationId: scope.organizationId,
            customerPersonId: { $in: prospects.map((prospect) => prospect.customerPersonId) },
            deletedAt: null,
          } as FilterQuery<ProspectSeat>,
          {},
          scope,
        )
      : Promise.resolve([] as ProspectSeat[]),
  ])
  const items = prospects.map((prospect) => {
    const seat = seats.find(
      (entry) =>
        entry.customerPersonId === prospect.customerPersonId &&
        entry.customerCompanyId === prospect.customerCompanyId &&
        entry.strategyId === prospect.strategyId,
    )
    const person = people.get(prospect.customerPersonId)
    return {
      id: prospect.id,
      kind: 'prospect' as const,
      customerPersonId: prospect.customerPersonId,
      customerCompanyId: prospect.customerCompanyId,
      strategyId: prospect.strategyId,
      strategyVersionId: prospect.strategyVersionId ?? null,
      personName: person?.displayName ?? null,
      companyName: companies.get(prospect.customerCompanyId)?.displayName ?? null,
      seatTitle: seat?.seatTitle ?? person?.jobTitle ?? null,
      seatRank: seat?.rank ?? null,
      seatRole: seat?.role ?? null,
      ownerUserId: prospect.ownerUserId ?? null,
      operatorUserId: prospect.operatorUserId ?? null,
      warmthLevel: prospect.warmthLevel ?? null,
      fitScore: prospect.fitScore ?? null,
      warmthScore: prospect.warmthScore ?? null,
      timingScore: prospect.timingScore ?? null,
      score: prospect.weightedScore ?? null,
      band: prospect.band ?? null,
      nextAction: prospect.nextAction ?? null,
      introUserId: prospect.introUserId ?? null,
      breakdown: prospect.scoreBreakdown ?? null,
      outreachState: prospect.outreachState,
      scoredAt: toIsoString(prospect.scoredAt),
      updatedAt: toIsoString(prospect.updatedAt),
    }
  })
  return { items, total }
}

async function listLikelyFacts(em: EntityManager, scope: Scope, userId: string, query: WorkListQuery, showAll: boolean) {
  const prospectWhere: Record<string, unknown> = {
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    deletedAt: null,
    ...visibilityWhere(userId, showAll),
  }
  if (query.strategyId) prospectWhere.strategyId = query.strategyId
  prospectWhere.customerPersonId = { $in: await livePersonIds(em, scope, prospectWhere) }
  const myProspects = await findWithDecryption(em, Prospect, prospectWhere as FilterQuery<Prospect>, { limit: 5000 }, scope)
  const companyIds = Array.from(new Set(myProspects.map((prospect) => prospect.customerCompanyId)))
  if (companyIds.length === 0) return { items: [], total: 0 }
  const where = {
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    customerCompanyId: { $in: companyIds },
    status: 'likely',
    deletedAt: null,
  } as FilterQuery<ProspectCompanyFact>
  const total = await em.count(ProspectCompanyFact, where)
  const facts = await findWithDecryption(
    em,
    ProspectCompanyFact,
    where,
    { orderBy: { createdAt: 'desc' }, limit: query.pageSize, offset: (query.page - 1) * query.pageSize },
    scope,
  )
  const companies = await loadCrmCompanies(em, scope, facts.map((fact) => fact.customerCompanyId))
  const items = facts.map((fact) => ({
    id: fact.id,
    kind: 'fact' as const,
    customerCompanyId: fact.customerCompanyId,
    companyName: companies.get(fact.customerCompanyId)?.displayName ?? null,
    strategyId: fact.strategyId ?? null,
    key: fact.key,
    value: fact.value,
    sourceUrl: fact.sourceUrl,
    observedAt: toDateOnly(fact.observedAt),
    confidence: fact.confidence ?? null,
    status: fact.status,
    origin: fact.origin,
    agentRunId: fact.agentRunId ?? null,
    updatedAt: toIsoString(fact.updatedAt),
  }))
  return { items, total }
}

function buildPage(query: WorkListQuery, items: Array<Record<string, unknown>>, total: number) {
  return {
    tab: query.tab,
    items,
    total,
    page: query.page,
    pageSize: query.pageSize,
    totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
  }
}

export async function GET(req: Request) {
  try {
    const context = await resolveProspectsRouteContext(req)
    const url = new URL(req.url)
    const query = workListQuerySchema.parse(Object.fromEntries(url.searchParams.entries()))
    const scope = { tenantId: context.tenantId, organizationId: context.organizationId }
    const container = context.ctx.container
    const showAll =
      query.scope === 'all' && (await userHasFeatures(container, context.userId, [PROSPECTS_FEATURES.reassign], scope))
    const em = (container.resolve('em') as EntityManager).fork()
    if (query.tab === 'confirm') {
      const facts = await listLikelyFacts(em, scope, context.userId, query, showAll)
      return NextResponse.json(buildPage(query, facts.items, facts.total))
    }
    const { items, total } = await listProspectRows(em, scope, context.userId, query, showAll)
    let responseItems: Array<Record<string, unknown>> = items
    if (items.length > 0) {
      let userFeatures: string[] | undefined
      try {
        const rbac = container.resolve('rbacService') as RbacLike
        userFeatures = await rbac.getGrantedFeatures?.(context.userId, scope)
      } catch {
        userFeatures = undefined
      }
      const enriched = await applyResponseEnrichers(items, PROSPECT_ENRICHER_TARGET, {
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
        userId: context.userId,
        em,
        container,
        userFeatures,
      })
      responseItems = enriched.items
    }
    return NextResponse.json(buildPage(query, responseItems, total))
  } catch (err) {
    return toProspectsErrorResponse(err, 'prospects.work_list')
  }
}

const workListItemSchema = z
  .object({
    id: z.string().uuid(),
    kind: z.enum(['prospect', 'fact']),
    customerCompanyId: z.string().uuid(),
    companyName: z.string().nullable(),
    strategyId: z.string().uuid().nullable(),
    score: z.number().nullable().optional(),
    band: z.string().nullable().optional(),
    nextAction: z.string().nullable().optional(),
    breakdown: z.unknown().optional(),
    updatedAt: z.string().nullable(),
  })
  .passthrough()

export const openApi: OpenApiRouteDoc = {
  tag: prospectsTag,
  summary: 'Ranked work list',
  methods: {
    GET: {
      summary: 'Ranked work list for the current user',
      description:
        'Prospects where the caller is the owner or the delegated operator, ranked by weighted score. `tab=next` (default) excludes on-hold and converted prospects, `tab=on_hold` lists on-hold prospects, `tab=confirm` lists Likely facts on the caller\'s companies. Managers may pass `scope=all`.',
      query: workListQuerySchema,
      responses: [
        {
          status: 200,
          description: 'Work list page',
          schema: z.object({
            tab: z.string(),
            items: z.array(workListItemSchema),
            total: z.number(),
            page: z.number(),
            pageSize: z.number(),
            totalPages: z.number(),
          }),
        },
        { status: 400, description: 'Invalid query', schema: prospectsErrorSchema },
      ],
    },
  },
}
