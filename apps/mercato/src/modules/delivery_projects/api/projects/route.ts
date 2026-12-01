import { z } from 'zod'
import type { EntityManager } from '@mikro-orm/postgresql'
import { makeCrudRoute, type CrudCtx } from '@open-mercato/shared/lib/crud/factory'
import { escapeLikePattern } from '@open-mercato/shared/lib/db/escapeLikePattern'
import { parseCommaSeparatedList } from '@open-mercato/shared/lib/string'
import type { Where, WhereValue } from '@open-mercato/shared/lib/query/types'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { DeliveryProject } from '../../data/entities'
import { PROJECT_ENTITY_ID, PROJECT_STATUSES } from '../../data/constants'
import { idSchema, projectCreateSchema, projectUpdateSchema } from '../../data/validators'
import { projectCrudEvents, projectCrudIndexer } from '../../commands/projects'
import { loadCustomerEntities } from '../../lib/customersBridge'
import { toDateOnly, type MilestoneProgress } from '../../lib/milestones'
import { loadMilestoneStatuses } from '../../lib/projectsService'
import { readDeleteId } from '../../commands/shared'
import {
  createDeliveryCrudOpenApi,
  createDeliveryPagedListResponseSchema,
  deliveryCreatedSchema,
  deliveryOkSchema,
  projectListItemSchema,
} from '../openapi'

const querySchema = z
  .object({
    id: z.string().uuid().optional(),
    ids: z.string().optional(),
    page: z.coerce.number().min(1).default(1),
    pageSize: z.coerce.number().min(1).max(100).default(50),
    sortField: z.string().optional().default('updatedAt'),
    sortDir: z.enum(['asc', 'desc']).optional().default('desc'),
    search: z.string().max(200).optional(),
    status: z.enum(PROJECT_STATUSES).optional(),
    dealId: z.string().uuid().optional(),
    customerCompanyId: z.string().uuid().optional(),
    customerPersonId: z.string().uuid().optional(),
    ownerUserId: z.string().uuid().optional(),
  })
  .passthrough()

type Query = z.infer<typeof querySchema>

const rawBodySchema = z.object({}).passthrough()

const listFields = [
  'id',
  'name',
  'deal_id',
  'customer_company_id',
  'customer_person_id',
  'owner_user_id',
  'status',
  'start_date',
  'end_date',
  'description',
  'tenant_id',
  'organization_id',
  'created_at',
  'updated_at',
]

const sortFieldMap: Record<string, string> = {
  name: 'name',
  status: 'status',
  startDate: 'start_date',
  start_date: 'start_date',
  endDate: 'end_date',
  createdAt: 'created_at',
  updatedAt: 'updated_at',
  updated_at: 'updated_at',
}

type ProjectRow = {
  id: string
  name: string
  deal_id?: string | null
  customer_company_id?: string | null
  customer_person_id?: string | null
  owner_user_id?: string | null
  status: string
  start_date?: unknown
  end_date?: unknown
  description?: string | null
  created_at?: unknown
  updated_at?: unknown
}

export type ProjectListItem = {
  id: string
  name: string
  dealId: string | null
  customerCompanyId: string | null
  customerCompanyName?: string | null
  customerPersonId: string | null
  customerPersonName?: string | null
  ownerUserId: string | null
  status: string
  startDate: string | null
  endDate: string | null
  description: string | null
  progress?: MilestoneProgress
  createdAt: string | null
  updatedAt: string | null
}

function toIsoTimestamp(value: unknown): string | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString()
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value)
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString()
  }
  return null
}

function readOptional(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

async function enrichProjects(items: ProjectListItem[], ctx: CrudCtx): Promise<void> {
  const tenantId = ctx.auth?.tenantId ?? null
  const organizationId = ctx.selectedOrganizationId ?? ctx.auth?.orgId ?? null
  if (!tenantId || !organizationId || items.length === 0) return
  const scope = { tenantId, organizationId }
  const em = (ctx.container.resolve('em') as EntityManager).fork()
  const customerIds = items.flatMap((item) => [item.customerCompanyId, item.customerPersonId]).filter((id): id is string => !!id)
  const [progress, customers] = await Promise.all([
    loadMilestoneStatuses(em, scope, items.map((item) => item.id)),
    loadCustomerEntities(em, scope, customerIds),
  ])
  for (const item of items) {
    item.progress = progress.get(item.id)
    item.customerCompanyName = item.customerCompanyId ? customers.get(item.customerCompanyId)?.displayName ?? null : null
    item.customerPersonName = item.customerPersonId ? customers.get(item.customerPersonId)?.displayName ?? null : null
  }
}

export const { metadata, GET, POST, PUT, DELETE } = makeCrudRoute({
  metadata: {
    GET: { requireAuth: true, requireFeatures: ['delivery_projects.view'] },
    POST: { requireAuth: true, requireFeatures: ['delivery_projects.manage'] },
    PUT: { requireAuth: true, requireFeatures: ['delivery_projects.manage'] },
    DELETE: { requireAuth: true, requireFeatures: ['delivery_projects.manage'] },
  },
  orm: {
    entity: DeliveryProject,
    idField: 'id',
    orgField: 'organizationId',
    tenantField: 'tenantId',
    softDeleteField: 'deletedAt',
  },
  events: projectCrudEvents,
  indexer: projectCrudIndexer,
  list: {
    schema: querySchema,
    entityId: PROJECT_ENTITY_ID,
    fields: listFields,
    sortFieldMap,
    buildFilters: async (query: Query): Promise<Where<Record<string, unknown>>> => {
      const filters: Where<Record<string, unknown>> = {}
      const target = filters as Record<string, WhereValue>
      const ids = parseCommaSeparatedList(query.ids)
      if (ids.length > 0) target.id = { $in: ids }
      if (query.id) target.id = query.id
      if (query.status) target.status = query.status
      if (query.dealId) target.deal_id = query.dealId
      if (query.customerCompanyId) target.customer_company_id = query.customerCompanyId
      if (query.customerPersonId) target.customer_person_id = query.customerPersonId
      if (query.ownerUserId) target.owner_user_id = query.ownerUserId
      if (query.search && query.search.trim()) {
        target.name = { $ilike: `%${escapeLikePattern(query.search.trim())}%` }
      }
      return filters
    },
    transformItem: (item: ProjectRow): ProjectListItem => ({
      id: String(item.id),
      name: String(item.name),
      dealId: readOptional(item.deal_id),
      customerCompanyId: readOptional(item.customer_company_id),
      customerPersonId: readOptional(item.customer_person_id),
      ownerUserId: readOptional(item.owner_user_id),
      status: String(item.status),
      startDate: toDateOnly(item.start_date),
      endDate: toDateOnly(item.end_date),
      description: readOptional(item.description),
      createdAt: toIsoTimestamp(item.created_at),
      updatedAt: toIsoTimestamp(item.updated_at),
    }),
  },
  hooks: {
    afterList: async (payload: { items?: ProjectListItem[] }, ctx) => {
      if (Array.isArray(payload?.items)) await enrichProjects(payload.items, ctx)
    },
  },
  actions: {
    create: {
      commandId: 'delivery_projects.project.create',
      schema: rawBodySchema,
      mapInput: ({ parsed }) => parsed,
      response: ({ result }) => ({ id: String(result.id) }),
      status: 201,
    },
    update: {
      commandId: 'delivery_projects.project.update',
      schema: rawBodySchema,
      mapInput: ({ parsed }) => parsed,
      response: () => ({ ok: true }),
    },
    delete: {
      commandId: 'delivery_projects.project.delete',
      mapInput: ({ raw }) => ({ id: readDeleteId(raw) }),
      response: () => ({ ok: true }),
    },
  },
})

export const openApi: OpenApiRouteDoc = createDeliveryCrudOpenApi({
  resourceName: 'Project',
  pluralName: 'Projects',
  querySchema,
  listResponseSchema: createDeliveryPagedListResponseSchema(projectListItemSchema),
  create: {
    schema: projectCreateSchema,
    description: 'Creates a delivery project manually. Projects from won BizDev deals are created automatically.',
    responseSchema: deliveryCreatedSchema,
  },
  update: {
    schema: projectUpdateSchema,
    description: 'Updates a delivery project. Honors the optimistic-lock header derived from `updatedAt`.',
    responseSchema: deliveryOkSchema,
  },
  del: {
    schema: idSchema,
    description: 'Soft-deletes a delivery project by id.',
    responseSchema: deliveryOkSchema,
  },
})
