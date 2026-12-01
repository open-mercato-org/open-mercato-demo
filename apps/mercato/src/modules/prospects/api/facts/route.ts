import { z } from 'zod'
import type { EntityManager } from '@mikro-orm/postgresql'
import { makeCrudRoute } from '@open-mercato/shared/lib/crud/factory'
import { parseCommaSeparatedList } from '@open-mercato/shared/lib/string'
import type { Where, WhereValue } from '@open-mercato/shared/lib/query/types'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { ProspectCompanyFact } from '../../data/entities'
import { FACT_STATUSES, PROSPECT_COMPANY_FACT_ENTITY_ID } from '../../data/constants'
import { factRecordSchema } from '../../data/validators'
import { loadCrmCompanies } from '../../lib/crm'
import { toDateOnly, toIsoString, toNumberOrNull } from '../../lib/format'
import { createProspectsCrudOpenApi, createProspectsPagedListResponseSchema, factItemSchema } from '../openapi'

const querySchema = z
  .object({
    id: z.string().uuid().optional(),
    ids: z.string().optional(),
    page: z.coerce.number().min(1).default(1),
    pageSize: z.coerce.number().min(1).max(100).default(50),
    sortField: z.string().optional().default('observedAt'),
    sortDir: z.enum(['asc', 'desc']).optional().default('desc'),
    customerCompanyId: z.string().uuid().optional(),
    strategyId: z.string().uuid().optional(),
    status: z.enum(FACT_STATUSES).optional(),
    key: z.string().max(120).optional(),
  })
  .passthrough()

type Query = z.infer<typeof querySchema>

type FactRow = {
  id: string
  customer_company_id: string
  strategy_id?: string | null
  key: string
  value: string
  source_url: string
  observed_at?: Date | string | null
  confidence?: number | string | null
  status: string
  origin: string
  agent_run_id?: string | null
  confirmed_by_user_id?: string | null
  confirmed_at?: Date | string | null
  rejected_reason?: string | null
  created_at?: Date | string | null
  updated_at?: Date | string | null
}

function transformItem(item: FactRow) {
  return {
    id: String(item.id),
    customerCompanyId: String(item.customer_company_id),
    strategyId: item.strategy_id ?? null,
    key: String(item.key),
    value: String(item.value ?? ''),
    sourceUrl: String(item.source_url ?? ''),
    observedAt: toDateOnly(item.observed_at),
    confidence: toNumberOrNull(item.confidence),
    status: String(item.status),
    origin: String(item.origin),
    agentRunId: item.agent_run_id ?? null,
    confirmedByUserId: item.confirmed_by_user_id ?? null,
    confirmedAt: toIsoString(item.confirmed_at),
    rejectedReason: item.rejected_reason ?? null,
    companyName: null as string | null,
    createdAt: toIsoString(item.created_at),
    updatedAt: toIsoString(item.updated_at),
  }
}

type FactItem = ReturnType<typeof transformItem>

export const { metadata, GET, POST } = makeCrudRoute({
  metadata: {
    GET: { requireAuth: true, requireFeatures: ['prospects.view'] },
    POST: { requireAuth: true, requireFeatures: ['prospects.facts.manage'] },
  },
  orm: {
    entity: ProspectCompanyFact,
    idField: 'id',
    orgField: 'organizationId',
    tenantField: 'tenantId',
    softDeleteField: 'deletedAt',
  },
  indexer: { entityType: PROSPECT_COMPANY_FACT_ENTITY_ID },
  list: {
    schema: querySchema,
    entityId: PROSPECT_COMPANY_FACT_ENTITY_ID,
    fields: [
      'id',
      'customer_company_id',
      'strategy_id',
      'key',
      'value',
      'source_url',
      'observed_at',
      'confidence',
      'status',
      'origin',
      'agent_run_id',
      'confirmed_by_user_id',
      'confirmed_at',
      'rejected_reason',
      'created_at',
      'updated_at',
    ],
    sortFieldMap: {
      observedAt: 'observed_at',
      createdAt: 'created_at',
      updatedAt: 'updated_at',
      key: 'key',
      status: 'status',
      confidence: 'confidence',
    },
    buildFilters: async (query: Query): Promise<Where<Record<string, unknown>>> => {
      const filters: Where<Record<string, unknown>> = {}
      const target = filters as Record<string, WhereValue>
      const ids = parseCommaSeparatedList(query.ids)
      if (ids.length > 0) target.id = { $in: ids }
      if (query.id) target.id = query.id
      if (query.customerCompanyId) target.customer_company_id = query.customerCompanyId
      if (query.strategyId) target.strategy_id = query.strategyId
      if (query.status) target.status = query.status
      if (query.key) target.key = query.key
      return filters
    },
    transformItem,
  },
  hooks: {
    afterList: async (payload, ctx) => {
      const items: FactItem[] = Array.isArray(payload?.items) ? payload.items : []
      const tenantId = ctx.auth?.tenantId
      const organizationId = ctx.selectedOrganizationId ?? ctx.auth?.orgId
      if (!tenantId || !organizationId || items.length === 0) return
      const em = (ctx.container.resolve('em') as EntityManager).fork()
      const companies = await loadCrmCompanies(em, { tenantId, organizationId }, items.map((item) => item.customerCompanyId))
      for (const item of items) item.companyName = companies.get(item.customerCompanyId)?.displayName ?? null
    },
  },
  actions: {
    create: {
      commandId: 'prospects.fact.record',
      schema: factRecordSchema,
      mapInput: ({ parsed }) => parsed,
      response: ({ result }) => ({ id: String(result.factId), status: result.status, supersededIds: result.supersededIds }),
      status: 201,
    },
  },
})

export const openApi: OpenApiRouteDoc = createProspectsCrudOpenApi({
  resourceName: 'Company fact',
  pluralName: 'Company facts',
  querySchema,
  listResponseSchema: createProspectsPagedListResponseSchema(factItemSchema),
  create: {
    schema: factRecordSchema,
    description:
      'Records a company fact with source URL and observed date. Human facts are confirmed; agent facts are confirmed when confidence ≥ the strategy version confidence threshold, otherwise Likely. A new value for the same key supersedes the previous fact.',
    responseSchema: z.object({ id: z.string().uuid(), status: z.string(), supersededIds: z.array(z.string().uuid()) }),
  },
})
