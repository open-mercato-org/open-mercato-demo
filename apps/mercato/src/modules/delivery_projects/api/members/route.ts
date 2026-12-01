import { z } from 'zod'
import { makeCrudRoute } from '@open-mercato/shared/lib/crud/factory'
import { parseCommaSeparatedList } from '@open-mercato/shared/lib/string'
import type { Where, WhereValue } from '@open-mercato/shared/lib/query/types'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { DeliveryProjectMember } from '../../data/entities'
import { MEMBER_ENTITY_ID, MEMBER_ROLES } from '../../data/constants'
import { idSchema, memberCreateSchema, memberUpdateSchema } from '../../data/validators'
import { memberCrudEvents, memberCrudIndexer } from '../../commands/members'
import { readDeleteId } from '../../commands/shared'
import {
  createDeliveryCrudOpenApi,
  createDeliveryPagedListResponseSchema,
  deliveryCreatedSchema,
  deliveryOkSchema,
  memberListItemSchema,
} from '../openapi'

const querySchema = z
  .object({
    id: z.string().uuid().optional(),
    ids: z.string().optional(),
    page: z.coerce.number().min(1).default(1),
    pageSize: z.coerce.number().min(1).max(100).default(100),
    sortField: z.string().optional().default('createdAt'),
    sortDir: z.enum(['asc', 'desc']).optional().default('asc'),
    projectId: z.string().uuid().optional(),
    userId: z.string().uuid().optional(),
    role: z.enum(MEMBER_ROLES).optional(),
  })
  .passthrough()

type Query = z.infer<typeof querySchema>

const rawBodySchema = z.object({}).passthrough()

type MemberRow = {
  id: string
  project_id: string
  user_id: string
  role: string
  created_at?: unknown
  updated_at?: unknown
}

function toIsoTimestamp(value: unknown): string | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString()
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value)
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString()
  }
  return null
}

export const { metadata, GET, POST, PUT, DELETE } = makeCrudRoute({
  metadata: {
    GET: { requireAuth: true, requireFeatures: ['delivery_projects.view'] },
    POST: { requireAuth: true, requireFeatures: ['delivery_projects.manage'] },
    PUT: { requireAuth: true, requireFeatures: ['delivery_projects.manage'] },
    DELETE: { requireAuth: true, requireFeatures: ['delivery_projects.manage'] },
  },
  orm: {
    entity: DeliveryProjectMember,
    idField: 'id',
    orgField: 'organizationId',
    tenantField: 'tenantId',
    softDeleteField: 'deletedAt',
  },
  events: memberCrudEvents,
  indexer: memberCrudIndexer,
  list: {
    schema: querySchema,
    entityId: MEMBER_ENTITY_ID,
    fields: ['id', 'project_id', 'user_id', 'role', 'tenant_id', 'organization_id', 'created_at', 'updated_at'],
    sortFieldMap: { createdAt: 'created_at', role: 'role', updatedAt: 'updated_at' },
    buildFilters: async (query: Query): Promise<Where<Record<string, unknown>>> => {
      const filters: Where<Record<string, unknown>> = {}
      const target = filters as Record<string, WhereValue>
      const ids = parseCommaSeparatedList(query.ids)
      if (ids.length > 0) target.id = { $in: ids }
      if (query.id) target.id = query.id
      if (query.projectId) target.project_id = query.projectId
      if (query.userId) target.user_id = query.userId
      if (query.role) target.role = query.role
      return filters
    },
    transformItem: (item: MemberRow) => ({
      id: String(item.id),
      projectId: String(item.project_id),
      userId: String(item.user_id),
      role: String(item.role),
      createdAt: toIsoTimestamp(item.created_at),
      updatedAt: toIsoTimestamp(item.updated_at),
    }),
  },
  actions: {
    create: {
      commandId: 'delivery_projects.member.create',
      schema: rawBodySchema,
      mapInput: ({ parsed }) => parsed,
      response: ({ result }) => ({ id: String(result.id) }),
      status: 201,
    },
    update: {
      commandId: 'delivery_projects.member.update',
      schema: rawBodySchema,
      mapInput: ({ parsed }) => parsed,
      response: () => ({ ok: true }),
    },
    delete: {
      commandId: 'delivery_projects.member.delete',
      mapInput: ({ raw }) => ({ id: readDeleteId(raw) }),
      response: () => ({ ok: true }),
    },
  },
})

export const openApi: OpenApiRouteDoc = createDeliveryCrudOpenApi({
  resourceName: 'Project member',
  pluralName: 'Project members',
  querySchema,
  listResponseSchema: createDeliveryPagedListResponseSchema(memberListItemSchema),
  create: {
    schema: memberCreateSchema,
    description: 'Adds a user to a delivery project team with a role (lead, member or sponsor).',
    responseSchema: deliveryCreatedSchema,
  },
  update: {
    schema: memberUpdateSchema,
    description: 'Changes the role of a team member. Honors the optimistic-lock header.',
    responseSchema: deliveryOkSchema,
  },
  del: {
    schema: idSchema,
    description: 'Removes a team member from a project.',
    responseSchema: deliveryOkSchema,
  },
})
