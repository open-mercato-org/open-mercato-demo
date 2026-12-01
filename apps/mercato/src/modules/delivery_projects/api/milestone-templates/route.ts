import { z } from 'zod'
import { makeCrudRoute } from '@open-mercato/shared/lib/crud/factory'
import { escapeLikePattern } from '@open-mercato/shared/lib/db/escapeLikePattern'
import { parseCommaSeparatedList } from '@open-mercato/shared/lib/string'
import type { Where, WhereValue } from '@open-mercato/shared/lib/query/types'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { DeliveryMilestoneTemplate, type MilestoneTemplateItem } from '../../data/entities'
import { TEMPLATE_ENTITY_ID } from '../../data/constants'
import { idSchema, templateCreateSchema, templateUpdateSchema } from '../../data/validators'
import { templateCrudEvents, templateCrudIndexer } from '../../commands/templates'
import { readDeleteId } from '../../commands/shared'
import {
  createDeliveryCrudOpenApi,
  createDeliveryPagedListResponseSchema,
  deliveryCreatedSchema,
  deliveryOkSchema,
  templateListItemSchema,
} from '../openapi'

const querySchema = z
  .object({
    id: z.string().uuid().optional(),
    ids: z.string().optional(),
    page: z.coerce.number().min(1).default(1),
    pageSize: z.coerce.number().min(1).max(100).default(50),
    sortField: z.string().optional().default('name'),
    sortDir: z.enum(['asc', 'desc']).optional().default('asc'),
    search: z.string().max(200).optional(),
    isDefault: z.enum(['true', 'false']).optional(),
  })
  .passthrough()

type Query = z.infer<typeof querySchema>

const rawBodySchema = z.object({}).passthrough()

type TemplateRow = {
  id: string
  name: string
  is_default: boolean | string
  items?: unknown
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

function readItems(value: unknown): MilestoneTemplateItem[] {
  const raw = typeof value === 'string' ? safeJson(value) : value
  if (!Array.isArray(raw)) return []
  return raw
    .filter((entry): entry is Record<string, unknown> => !!entry && typeof entry === 'object')
    .map((entry) => ({
      title: typeof entry.title === 'string' ? entry.title : '',
      offsetDays: Number(entry.offsetDays) || 0,
      sequence: Number(entry.sequence) || 0,
    }))
}

function safeJson(value: string): unknown {
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

export const { metadata, GET, POST, PUT, DELETE } = makeCrudRoute({
  metadata: {
    GET: { requireAuth: true, requireFeatures: ['delivery_projects.view'] },
    POST: { requireAuth: true, requireFeatures: ['delivery_projects.templates.manage'] },
    PUT: { requireAuth: true, requireFeatures: ['delivery_projects.templates.manage'] },
    DELETE: { requireAuth: true, requireFeatures: ['delivery_projects.templates.manage'] },
  },
  orm: {
    entity: DeliveryMilestoneTemplate,
    idField: 'id',
    orgField: 'organizationId',
    tenantField: 'tenantId',
    softDeleteField: 'deletedAt',
  },
  events: templateCrudEvents,
  indexer: templateCrudIndexer,
  list: {
    schema: querySchema,
    entityId: TEMPLATE_ENTITY_ID,
    fields: ['id', 'name', 'is_default', 'items', 'tenant_id', 'organization_id', 'created_at', 'updated_at'],
    sortFieldMap: { name: 'name', isDefault: 'is_default', updatedAt: 'updated_at' },
    buildFilters: async (query: Query): Promise<Where<Record<string, unknown>>> => {
      const filters: Where<Record<string, unknown>> = {}
      const target = filters as Record<string, WhereValue>
      const ids = parseCommaSeparatedList(query.ids)
      if (ids.length > 0) target.id = { $in: ids }
      if (query.id) target.id = query.id
      if (query.isDefault) target.is_default = query.isDefault === 'true'
      if (query.search && query.search.trim()) target.name = { $ilike: `%${escapeLikePattern(query.search.trim())}%` }
      return filters
    },
    transformItem: (item: TemplateRow) => ({
      id: String(item.id),
      name: String(item.name),
      isDefault: item.is_default === true || item.is_default === 'true',
      items: readItems(item.items),
      updatedAt: toIsoTimestamp(item.updated_at),
    }),
  },
  actions: {
    create: {
      commandId: 'delivery_projects.template.create',
      schema: rawBodySchema,
      mapInput: ({ parsed }) => parsed,
      response: ({ result }) => ({ id: String(result.id) }),
      status: 201,
    },
    update: {
      commandId: 'delivery_projects.template.update',
      schema: rawBodySchema,
      mapInput: ({ parsed }) => parsed,
      response: () => ({ ok: true }),
    },
    delete: {
      commandId: 'delivery_projects.template.delete',
      mapInput: ({ raw }) => ({ id: readDeleteId(raw) }),
      response: () => ({ ok: true }),
    },
  },
})

export const openApi: OpenApiRouteDoc = createDeliveryCrudOpenApi({
  resourceName: 'Milestone template',
  pluralName: 'Milestone templates',
  querySchema,
  listResponseSchema: createDeliveryPagedListResponseSchema(templateListItemSchema),
  create: {
    schema: templateCreateSchema,
    description: 'Creates a milestone template (1–20 items). Setting `isDefault` clears the flag on other templates.',
    responseSchema: deliveryCreatedSchema,
  },
  update: {
    schema: templateUpdateSchema,
    description: 'Updates a milestone template. Honors the optimistic-lock header.',
    responseSchema: deliveryOkSchema,
  },
  del: {
    schema: idSchema,
    description: 'Soft-deletes a milestone template.',
    responseSchema: deliveryOkSchema,
  },
})
