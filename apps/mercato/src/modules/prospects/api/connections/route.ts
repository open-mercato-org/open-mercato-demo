import { z } from 'zod'
import { makeCrudRoute, type CrudCtx } from '@open-mercato/shared/lib/crud/factory'
import { parseCommaSeparatedList } from '@open-mercato/shared/lib/string'
import type { Where, WhereValue } from '@open-mercato/shared/lib/query/types'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { ProspectTeamConnection } from '../../data/entities'
import { CONNECTION_STRENGTHS, PROSPECT_TEAM_CONNECTION_ENTITY_ID } from '../../data/constants'
import { connectionCreateSchema } from '../../data/validators'
import { readDeleteId, toDateOnly, toIsoString } from '../../lib/format'
import { connectionItemSchema, createProspectsCrudOpenApi, createProspectsPagedListResponseSchema } from '../openapi'

const NO_MATCH_ID = '00000000-0000-0000-0000-000000000000'

const querySchema = z
  .object({
    id: z.string().uuid().optional(),
    ids: z.string().optional(),
    page: z.coerce.number().min(1).default(1),
    pageSize: z.coerce.number().min(1).max(100).default(50),
    sortField: z.string().optional().default('updatedAt'),
    sortDir: z.enum(['asc', 'desc']).optional().default('desc'),
    customerPersonId: z.string().uuid().optional(),
    strength: z.enum(CONNECTION_STRENGTHS).optional(),
    matched: z.enum(['true', 'false']).optional(),
    scope: z.enum(['mine', 'team']).default('mine'),
  })
  .passthrough()

type Query = z.infer<typeof querySchema>

type ConnectionRow = {
  id: string
  user_id: string
  customer_person_id?: string | null
  full_name?: string | null
  company_name?: string | null
  position?: string | null
  profile_url?: string | null
  strength: string
  source: string
  connected_on?: Date | string | null
  updated_at?: Date | string | null
}

export const { metadata, GET, POST, DELETE } = makeCrudRoute({
  metadata: {
    GET: { requireAuth: true, requireFeatures: ['prospects.view'] },
    POST: { requireAuth: true, requireFeatures: ['prospects.connections.import'] },
    DELETE: { requireAuth: true, requireFeatures: ['prospects.connections.import'] },
  },
  orm: {
    entity: ProspectTeamConnection,
    idField: 'id',
    orgField: 'organizationId',
    tenantField: 'tenantId',
    softDeleteField: 'deletedAt',
  },
  indexer: { entityType: PROSPECT_TEAM_CONNECTION_ENTITY_ID },
  list: {
    schema: querySchema,
    entityId: PROSPECT_TEAM_CONNECTION_ENTITY_ID,
    fields: [
      'id',
      'user_id',
      'customer_person_id',
      'full_name',
      'company_name',
      'position',
      'profile_url',
      'strength',
      'source',
      'connected_on',
      'updated_at',
    ],
    sortFieldMap: { updatedAt: 'updated_at', strength: 'strength', connectedOn: 'connected_on' },
    buildFilters: async (query: Query, ctx: CrudCtx): Promise<Where<Record<string, unknown>>> => {
      const filters: Where<Record<string, unknown>> = {}
      const target = filters as Record<string, WhereValue>
      const ids = parseCommaSeparatedList(query.ids)
      if (ids.length > 0) target.id = { $in: ids }
      if (query.id) target.id = query.id
      if (query.scope === 'mine' || !query.customerPersonId) target.user_id = ctx.auth?.sub ?? NO_MATCH_ID
      if (query.customerPersonId) target.customer_person_id = query.customerPersonId
      if (query.strength) target.strength = query.strength
      if (query.matched === 'true') target.customer_person_id = query.customerPersonId ?? { $ne: null }
      if (query.matched === 'false') target.customer_person_id = null
      return filters
    },
    transformItem: (item: ConnectionRow) => ({
      id: String(item.id),
      userId: String(item.user_id),
      customerPersonId: item.customer_person_id ?? null,
      fullName: item.full_name ?? null,
      companyName: item.company_name ?? null,
      position: item.position ?? null,
      profileUrl: item.profile_url ?? null,
      strength: String(item.strength),
      source: String(item.source),
      connectedOn: toDateOnly(item.connected_on),
      updatedAt: toIsoString(item.updated_at),
    }),
  },
  actions: {
    create: {
      commandId: 'prospects.connection.create',
      schema: connectionCreateSchema,
      mapInput: ({ parsed }) => parsed,
      response: ({ result }) => ({ id: String(result.connectionId) }),
      status: 201,
    },
    delete: {
      commandId: 'prospects.connection.delete',
      mapInput: ({ raw }) => ({ id: readDeleteId(raw) }),
      response: () => ({ ok: true }),
    },
  },
})

export const openApi: OpenApiRouteDoc = createProspectsCrudOpenApi({
  resourceName: 'Team connection',
  pluralName: 'Team connections',
  querySchema,
  listResponseSchema: createProspectsPagedListResponseSchema(connectionItemSchema),
  create: {
    schema: connectionCreateSchema,
    description: 'Adds a team connection for the calling user by hand. The person is matched by profile URL, then by full name + company.',
  },
  del: {
    schema: z.object({ id: z.string().uuid() }),
    description: "Removes one of the caller's own team connections.",
  },
})
