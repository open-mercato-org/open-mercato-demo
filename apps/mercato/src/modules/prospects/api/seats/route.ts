import { z } from 'zod'
import type { EntityManager } from '@mikro-orm/postgresql'
import { makeCrudRoute } from '@open-mercato/shared/lib/crud/factory'
import { parseCommaSeparatedList } from '@open-mercato/shared/lib/string'
import type { Where, WhereValue } from '@open-mercato/shared/lib/query/types'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { ProspectSeat } from '../../data/entities'
import { PROSPECT_SEAT_ENTITY_ID } from '../../data/constants'
import { seatSetSchema } from '../../data/validators'
import { loadCrmPeople } from '../../lib/crm'
import { toIsoString } from '../../lib/format'
import { createProspectsCrudOpenApi, createProspectsPagedListResponseSchema, seatItemSchema } from '../openapi'

const querySchema = z
  .object({
    id: z.string().uuid().optional(),
    ids: z.string().optional(),
    page: z.coerce.number().min(1).default(1),
    pageSize: z.coerce.number().min(1).max(100).default(50),
    sortField: z.string().optional().default('rank'),
    sortDir: z.enum(['asc', 'desc']).optional().default('asc'),
    customerCompanyId: z.string().uuid().optional(),
    customerPersonId: z.string().uuid().optional(),
    strategyId: z.string().uuid().optional(),
  })
  .passthrough()

type Query = z.infer<typeof querySchema>

type SeatRow = {
  id: string
  customer_company_id: string
  strategy_id: string
  customer_person_id: string
  rank: number | string
  role: string
  seat_title: string
  rationale?: string | null
  source_url?: string | null
  origin: string
  agent_run_id?: string | null
  updated_at?: Date | string | null
}

function transformItem(item: SeatRow) {
  return {
    id: String(item.id),
    customerCompanyId: String(item.customer_company_id),
    strategyId: String(item.strategy_id),
    customerPersonId: String(item.customer_person_id),
    rank: Number(item.rank),
    role: String(item.role),
    seatTitle: String(item.seat_title ?? ''),
    rationale: item.rationale ?? null,
    sourceUrl: item.source_url ?? null,
    origin: String(item.origin),
    agentRunId: item.agent_run_id ?? null,
    personName: null as string | null,
    personProfileUrl: null as string | null,
    updatedAt: toIsoString(item.updated_at),
  }
}

type SeatItem = ReturnType<typeof transformItem>

export const { metadata, GET, POST } = makeCrudRoute({
  metadata: {
    GET: { requireAuth: true, requireFeatures: ['prospects.view'] },
    POST: { requireAuth: true, requireFeatures: ['prospects.seats.manage'] },
  },
  orm: {
    entity: ProspectSeat,
    idField: 'id',
    orgField: 'organizationId',
    tenantField: 'tenantId',
    softDeleteField: 'deletedAt',
  },
  indexer: { entityType: PROSPECT_SEAT_ENTITY_ID },
  list: {
    schema: querySchema,
    entityId: PROSPECT_SEAT_ENTITY_ID,
    fields: [
      'id',
      'customer_company_id',
      'strategy_id',
      'customer_person_id',
      'rank',
      'role',
      'seat_title',
      'rationale',
      'source_url',
      'origin',
      'agent_run_id',
      'updated_at',
    ],
    sortFieldMap: { rank: 'rank', updatedAt: 'updated_at', seatTitle: 'seat_title' },
    buildFilters: async (query: Query): Promise<Where<Record<string, unknown>>> => {
      const filters: Where<Record<string, unknown>> = {}
      const target = filters as Record<string, WhereValue>
      const ids = parseCommaSeparatedList(query.ids)
      if (ids.length > 0) target.id = { $in: ids }
      if (query.id) target.id = query.id
      if (query.customerCompanyId) target.customer_company_id = query.customerCompanyId
      if (query.customerPersonId) target.customer_person_id = query.customerPersonId
      if (query.strategyId) target.strategy_id = query.strategyId
      return filters
    },
    transformItem,
  },
  hooks: {
    afterList: async (payload, ctx) => {
      const items: SeatItem[] = Array.isArray(payload?.items) ? payload.items : []
      const tenantId = ctx.auth?.tenantId
      const organizationId = ctx.selectedOrganizationId ?? ctx.auth?.orgId
      if (!tenantId || !organizationId || items.length === 0) return
      const em = (ctx.container.resolve('em') as EntityManager).fork()
      const people = await loadCrmPeople(em, { tenantId, organizationId }, items.map((item) => item.customerPersonId))
      for (const item of items) {
        const person = people.get(item.customerPersonId)
        item.personName = person?.displayName ?? null
        item.personProfileUrl = person?.linkedInUrl ?? null
      }
    },
  },
  actions: {
    create: {
      commandId: 'prospects.seat.set',
      schema: seatSetSchema,
      mapInput: ({ parsed }) => parsed,
      response: ({ result }) => ({
        id: String(result.seatId),
        customerPersonId: result.customerPersonId,
        prospectId: result.prospectId,
        personCreated: result.personCreated,
        created: result.created,
        matchedConnections: result.matchedConnections,
      }),
      status: 201,
    },
  },
})

export const openApi: OpenApiRouteDoc = createProspectsCrudOpenApi({
  resourceName: 'Seat',
  pluralName: 'Seats',
  querySchema,
  listResponseSchema: createProspectsPagedListResponseSchema(seatItemSchema),
  create: {
    schema: seatSetSchema,
    description:
      'Sets a ranked seat (1 = champion, 2–3 = backups). Creates or reuses the CRM person (dedupe by public profile URL, then name within the company) and the person↔company link through customers commands, then ensures a prospect row. 409 `rank_taken` when the rank holds another person.',
    responseSchema: z.object({
      id: z.string().uuid(),
      customerPersonId: z.string().uuid(),
      prospectId: z.string().uuid(),
      personCreated: z.boolean(),
      created: z.boolean(),
      matchedConnections: z.number(),
    }),
  },
})
