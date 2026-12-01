import { z } from 'zod'
import { makeCrudRoute } from '@open-mercato/shared/lib/crud/factory'
import { parseCommaSeparatedList } from '@open-mercato/shared/lib/string'
import type { Where, WhereValue } from '@open-mercato/shared/lib/query/types'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { Prospect } from '../../data/entities'
import { BANDS, NEXT_ACTIONS, OUTREACH_STATES, PROSPECT_ENRICHER_TARGET, PROSPECT_ENTITY_ID } from '../../data/constants'
import { toIsoString, toNumberOrNull } from '../../lib/format'
import { createProspectsCrudOpenApi, createProspectsPagedListResponseSchema, prospectItemSchema } from '../openapi'

const querySchema = z
  .object({
    id: z.string().uuid().optional(),
    ids: z.string().optional(),
    page: z.coerce.number().min(1).default(1),
    pageSize: z.coerce.number().min(1).max(100).default(25),
    sortField: z.string().optional().default('weightedScore'),
    sortDir: z.enum(['asc', 'desc']).optional().default('desc'),
    customerPersonId: z.string().uuid().optional(),
    customerCompanyId: z.string().uuid().optional(),
    strategyId: z.string().uuid().optional(),
    band: z.enum(BANDS).optional(),
    nextAction: z.enum(NEXT_ACTIONS).optional(),
    outreachState: z.enum(OUTREACH_STATES).optional(),
    ownerUserId: z.string().uuid().optional(),
    operatorUserId: z.string().uuid().optional(),
  })
  .passthrough()

type Query = z.infer<typeof querySchema>

type ProspectRow = {
  id: string
  customer_person_id: string
  customer_company_id: string
  strategy_id: string
  strategy_version_id?: string | null
  owner_user_id?: string | null
  operator_user_id?: string | null
  warmth_level?: string | null
  fit_score?: number | string | null
  warmth_score?: number | string | null
  timing_score?: number | string | null
  weighted_score?: number | string | null
  band?: string | null
  next_action?: string | null
  intro_user_id?: string | null
  score_breakdown?: unknown
  outreach_state: string
  scored_at?: Date | string | null
  updated_at?: Date | string | null
}

export function transformProspectRow(item: ProspectRow) {
  return {
    id: String(item.id),
    customerPersonId: String(item.customer_person_id),
    customerCompanyId: String(item.customer_company_id),
    strategyId: String(item.strategy_id),
    strategyVersionId: item.strategy_version_id ?? null,
    ownerUserId: item.owner_user_id ?? null,
    operatorUserId: item.operator_user_id ?? null,
    warmthLevel: item.warmth_level ?? null,
    fitScore: toNumberOrNull(item.fit_score),
    warmthScore: toNumberOrNull(item.warmth_score),
    timingScore: toNumberOrNull(item.timing_score),
    weightedScore: toNumberOrNull(item.weighted_score),
    band: item.band ?? null,
    nextAction: item.next_action ?? null,
    introUserId: item.intro_user_id ?? null,
    breakdown: item.score_breakdown ?? null,
    outreachState: String(item.outreach_state),
    scoredAt: toIsoString(item.scored_at),
    updatedAt: toIsoString(item.updated_at),
  }
}

export const { metadata, GET } = makeCrudRoute({
  metadata: {
    GET: { requireAuth: true, requireFeatures: ['prospects.view'] },
  },
  orm: {
    entity: Prospect,
    idField: 'id',
    orgField: 'organizationId',
    tenantField: 'tenantId',
    softDeleteField: 'deletedAt',
  },
  indexer: { entityType: PROSPECT_ENTITY_ID },
  enrichers: { entityId: PROSPECT_ENRICHER_TARGET },
  list: {
    schema: querySchema,
    entityId: PROSPECT_ENTITY_ID,
    fields: [
      'id',
      'customer_person_id',
      'customer_company_id',
      'strategy_id',
      'strategy_version_id',
      'owner_user_id',
      'operator_user_id',
      'warmth_level',
      'fit_score',
      'warmth_score',
      'timing_score',
      'weighted_score',
      'band',
      'next_action',
      'intro_user_id',
      'score_breakdown',
      'outreach_state',
      'scored_at',
      'updated_at',
    ],
    sortFieldMap: {
      weightedScore: 'weighted_score',
      fitScore: 'fit_score',
      warmthScore: 'warmth_score',
      timingScore: 'timing_score',
      scoredAt: 'scored_at',
      updatedAt: 'updated_at',
      band: 'band',
    },
    buildFilters: async (query: Query): Promise<Where<Record<string, unknown>>> => {
      const filters: Where<Record<string, unknown>> = {}
      const target = filters as Record<string, WhereValue>
      const ids = parseCommaSeparatedList(query.ids)
      if (ids.length > 0) target.id = { $in: ids }
      if (query.id) target.id = query.id
      if (query.customerPersonId) target.customer_person_id = query.customerPersonId
      if (query.customerCompanyId) target.customer_company_id = query.customerCompanyId
      if (query.strategyId) target.strategy_id = query.strategyId
      if (query.band) target.band = query.band
      if (query.nextAction) target.next_action = query.nextAction
      if (query.outreachState) target.outreach_state = query.outreachState
      if (query.ownerUserId) target.owner_user_id = query.ownerUserId
      if (query.operatorUserId) target.operator_user_id = query.operatorUserId
      return filters
    },
    transformItem: transformProspectRow,
  },
})

export const openApi: OpenApiRouteDoc = createProspectsCrudOpenApi({
  resourceName: 'Prospect',
  pluralName: 'Prospects',
  querySchema,
  listResponseSchema: createProspectsPagedListResponseSchema(prospectItemSchema),
})
