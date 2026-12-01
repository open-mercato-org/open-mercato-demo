import { z } from 'zod'
import type { EntityManager } from '@mikro-orm/postgresql'
import { makeCrudRoute } from '@open-mercato/shared/lib/crud/factory'
import { parseCommaSeparatedList } from '@open-mercato/shared/lib/string'
import type { Where, WhereValue } from '@open-mercato/shared/lib/query/types'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { ProspectCompanyProfile } from '../../data/entities'
import { COMPANY_SOURCES, PROSPECT_COMPANY_PROFILE_ENTITY_ID, RESEARCH_STATUSES } from '../../data/constants'
import { companyAddSchema } from '../../data/validators'
import { loadCrmCompanies } from '../../lib/crm'
import { readDeleteId, toIsoString } from '../../lib/format'
import { createProspectsCrudOpenApi, createProspectsPagedListResponseSchema, profileItemSchema } from '../openapi'

const querySchema = z
  .object({
    id: z.string().uuid().optional(),
    ids: z.string().optional(),
    page: z.coerce.number().min(1).default(1),
    pageSize: z.coerce.number().min(1).max(100).default(25),
    sortField: z.string().optional().default('createdAt'),
    sortDir: z.enum(['asc', 'desc']).optional().default('desc'),
    strategyId: z.string().uuid().optional(),
    customerCompanyId: z.string().uuid().optional(),
    source: z.enum(COMPANY_SOURCES).optional(),
    researchStatus: z.enum(RESEARCH_STATUSES).optional(),
  })
  .passthrough()

type Query = z.infer<typeof querySchema>

type ProfileRow = {
  id: string
  customer_company_id: string
  strategy_id: string
  source: string
  discovery_reason?: string | null
  agent_run_id?: string | null
  research_status: string
  last_researched_at?: Date | string | null
  created_at?: Date | string | null
  updated_at?: Date | string | null
}

type ProfileItem = ReturnType<typeof transformItem>

function transformItem(item: ProfileRow) {
  return {
    id: String(item.id),
    customerCompanyId: String(item.customer_company_id),
    strategyId: String(item.strategy_id),
    source: String(item.source),
    discoveryReason: item.discovery_reason ?? null,
    agentRunId: item.agent_run_id ?? null,
    researchStatus: String(item.research_status),
    lastResearchedAt: toIsoString(item.last_researched_at),
    companyName: null as string | null,
    domain: null as string | null,
    createdAt: toIsoString(item.created_at),
    updatedAt: toIsoString(item.updated_at),
  }
}

export const { metadata, GET, POST, DELETE } = makeCrudRoute({
  metadata: {
    GET: { requireAuth: true, requireFeatures: ['prospects.view'] },
    POST: { requireAuth: true, requireFeatures: ['prospects.companies.manage'] },
    DELETE: { requireAuth: true, requireFeatures: ['prospects.companies.manage'] },
  },
  orm: {
    entity: ProspectCompanyProfile,
    idField: 'id',
    orgField: 'organizationId',
    tenantField: 'tenantId',
    softDeleteField: 'deletedAt',
  },
  indexer: { entityType: PROSPECT_COMPANY_PROFILE_ENTITY_ID },
  list: {
    schema: querySchema,
    entityId: PROSPECT_COMPANY_PROFILE_ENTITY_ID,
    fields: [
      'id',
      'customer_company_id',
      'strategy_id',
      'source',
      'discovery_reason',
      'agent_run_id',
      'research_status',
      'last_researched_at',
      'created_at',
      'updated_at',
    ],
    sortFieldMap: { createdAt: 'created_at', updatedAt: 'updated_at', source: 'source', researchStatus: 'research_status' },
    buildFilters: async (query: Query): Promise<Where<Record<string, unknown>>> => {
      const filters: Where<Record<string, unknown>> = {}
      const target = filters as Record<string, WhereValue>
      const ids = parseCommaSeparatedList(query.ids)
      if (ids.length > 0) target.id = { $in: ids }
      if (query.id) target.id = query.id
      if (query.strategyId) target.strategy_id = query.strategyId
      if (query.customerCompanyId) target.customer_company_id = query.customerCompanyId
      if (query.source) target.source = query.source
      if (query.researchStatus) target.research_status = query.researchStatus
      return filters
    },
    transformItem,
  },
  hooks: {
    afterList: async (payload, ctx) => {
      const items: ProfileItem[] = Array.isArray(payload?.items) ? payload.items : []
      const tenantId = ctx.auth?.tenantId
      const organizationId = ctx.selectedOrganizationId ?? ctx.auth?.orgId
      if (!tenantId || !organizationId || items.length === 0) return
      const em = (ctx.container.resolve('em') as EntityManager).fork()
      const companies = await loadCrmCompanies(em, { tenantId, organizationId }, items.map((item) => item.customerCompanyId))
      for (const item of items) {
        const company = companies.get(item.customerCompanyId)
        item.companyName = company?.displayName ?? null
        item.domain = company?.domain ?? null
      }
    },
  },
  actions: {
    create: {
      commandId: 'prospects.company.add',
      schema: companyAddSchema,
      mapInput: ({ parsed }) => parsed,
      response: ({ result }) => ({
        id: String(result.profileId),
        customerCompanyId: result.customerCompanyId,
        created: result.created,
        companyCreated: result.companyCreated,
        matchedBy: result.matchedBy,
      }),
      status: 201,
    },
    delete: {
      commandId: 'prospects.company.remove',
      mapInput: ({ raw }) => ({ id: readDeleteId(raw) }),
      response: () => ({ ok: true }),
    },
  },
})

export const openApi: OpenApiRouteDoc = createProspectsCrudOpenApi({
  resourceName: 'Prospect company',
  pluralName: 'Prospect companies',
  querySchema,
  listResponseSchema: createProspectsPagedListResponseSchema(profileItemSchema),
  create: {
    schema: companyAddSchema,
    description:
      'Adds a company to a strategy by hand. Finds or creates the CRM company (dedupe by normalised domain, then exact name), upserts the prospect profile and emits `prospects.company.added`.',
    responseSchema: z.object({
      id: z.string().uuid(),
      customerCompanyId: z.string().uuid(),
      created: z.boolean(),
      companyCreated: z.boolean(),
      matchedBy: z.string().nullable(),
    }),
  },
  del: {
    schema: z.object({ id: z.string().uuid() }),
    description: 'Removes the company from the strategy (soft-deletes the prospect profile, its seats and prospect rows). The CRM company is kept.',
  },
})
