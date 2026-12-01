import { z } from 'zod'
import { makeCrudRoute } from '@open-mercato/shared/lib/crud/factory'
import { parseCommaSeparatedList } from '@open-mercato/shared/lib/string'
import type { Where, WhereValue } from '@open-mercato/shared/lib/query/types'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { DeliveryProjectMilestone } from '../../data/entities'
import { MILESTONE_ENTITY_ID, MILESTONE_STATUSES } from '../../data/constants'
import { idSchema, milestoneCreateSchema, milestoneUpdateSchema } from '../../data/validators'
import { milestoneCrudEvents, milestoneCrudIndexer } from '../../commands/milestones'
import { readDeleteId } from '../../commands/shared'
import { toDateOnly } from '../../lib/milestones'
import {
  createDeliveryCrudOpenApi,
  createDeliveryPagedListResponseSchema,
  deliveryCreatedSchema,
  deliveryOkSchema,
  milestoneListItemSchema,
} from '../openapi'

const querySchema = z
  .object({
    id: z.string().uuid().optional(),
    ids: z.string().optional(),
    page: z.coerce.number().min(1).default(1),
    pageSize: z.coerce.number().min(1).max(100).default(100),
    sortField: z.string().optional().default('sequence'),
    sortDir: z.enum(['asc', 'desc']).optional().default('asc'),
    projectId: z.string().uuid().optional(),
    status: z.enum(MILESTONE_STATUSES).optional(),
  })
  .passthrough()

type Query = z.infer<typeof querySchema>

const rawBodySchema = z.object({}).passthrough()

type MilestoneRow = {
  id: string
  project_id: string
  title: string
  sequence: number | string
  due_date?: unknown
  status: string
  completed_at?: unknown
  completed_by_user_id?: string | null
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
    entity: DeliveryProjectMilestone,
    idField: 'id',
    orgField: 'organizationId',
    tenantField: 'tenantId',
    softDeleteField: 'deletedAt',
  },
  events: milestoneCrudEvents,
  indexer: milestoneCrudIndexer,
  list: {
    schema: querySchema,
    entityId: MILESTONE_ENTITY_ID,
    fields: [
      'id',
      'project_id',
      'title',
      'sequence',
      'due_date',
      'status',
      'completed_at',
      'completed_by_user_id',
      'tenant_id',
      'organization_id',
      'created_at',
      'updated_at',
    ],
    sortFieldMap: { sequence: 'sequence', dueDate: 'due_date', status: 'status', title: 'title', updatedAt: 'updated_at' },
    buildFilters: async (query: Query): Promise<Where<Record<string, unknown>>> => {
      const filters: Where<Record<string, unknown>> = {}
      const target = filters as Record<string, WhereValue>
      const ids = parseCommaSeparatedList(query.ids)
      if (ids.length > 0) target.id = { $in: ids }
      if (query.id) target.id = query.id
      if (query.projectId) target.project_id = query.projectId
      if (query.status) target.status = query.status
      return filters
    },
    transformItem: (item: MilestoneRow) => ({
      id: String(item.id),
      projectId: String(item.project_id),
      title: String(item.title),
      sequence: Number(item.sequence) || 0,
      dueDate: toDateOnly(item.due_date),
      status: String(item.status),
      completedAt: toIsoTimestamp(item.completed_at),
      completedByUserId: typeof item.completed_by_user_id === 'string' ? item.completed_by_user_id : null,
      updatedAt: toIsoTimestamp(item.updated_at),
    }),
  },
  actions: {
    create: {
      commandId: 'delivery_projects.milestone.create',
      schema: rawBodySchema,
      mapInput: ({ parsed }) => parsed,
      response: ({ result }) => ({ id: String(result.id) }),
      status: 201,
    },
    update: {
      commandId: 'delivery_projects.milestone.update',
      schema: rawBodySchema,
      mapInput: ({ parsed }) => parsed,
      response: () => ({ ok: true }),
    },
    delete: {
      commandId: 'delivery_projects.milestone.delete',
      mapInput: ({ raw }) => ({ id: readDeleteId(raw) }),
      response: () => ({ ok: true }),
    },
  },
})

export const openApi: OpenApiRouteDoc = createDeliveryCrudOpenApi({
  resourceName: 'Milestone',
  pluralName: 'Milestones',
  querySchema,
  listResponseSchema: createDeliveryPagedListResponseSchema(milestoneListItemSchema),
  create: {
    schema: milestoneCreateSchema,
    description: 'Adds a milestone to a delivery project.',
    responseSchema: deliveryCreatedSchema,
  },
  update: {
    schema: milestoneUpdateSchema,
    description: 'Updates a milestone. Setting status `done` records the completing user and time. Honors the optimistic-lock header.',
    responseSchema: deliveryOkSchema,
  },
  del: {
    schema: idSchema,
    description: 'Soft-deletes a milestone.',
    responseSchema: deliveryOkSchema,
  },
})
