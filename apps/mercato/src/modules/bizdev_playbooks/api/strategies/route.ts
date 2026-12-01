import { z } from 'zod'
import type { EntityManager } from '@mikro-orm/postgresql'
import { makeCrudRoute, type CrudCtx } from '@open-mercato/shared/lib/crud/factory'
import { isIdsParamProvided, parseIdsParam } from '@open-mercato/shared/lib/crud/ids'
import { escapeLikePattern } from '@open-mercato/shared/lib/db/escapeLikePattern'
import { findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import type { Where, WhereValue } from '@open-mercato/shared/lib/query/types'
import { BizdevStrategy, BizdevStrategyVersion } from '../../data/entities'
import {
  strategyCreateSchema,
  strategyStatusSchema,
  strategyUpdateSchema,
  strategyVersionStatusSchema,
} from '../../data/validators'
import { STRATEGY_ENTITY_ID, strategyCrudEvents, strategyCrudIndexer } from '../../commands/shared'
import { readString, toIso, toRecord } from '../../lib/serialization'
import {
  createPlaybookCrudOpenApi,
  createPlaybookPagedListResponseSchema,
  playbookCreatedSchema,
  playbookOkSchema,
} from '../openapi'

const querySchema = z
  .object({
    id: z.string().uuid().optional(),
    ids: z.string().optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(50),
    sortField: z.enum(['name', 'status', 'createdAt', 'updatedAt']).optional(),
    sortDir: z.enum(['asc', 'desc']).optional(),
    status: strategyStatusSchema.optional(),
    managerUserId: z.string().uuid().optional(),
    q: z.string().trim().max(200).optional(),
  })
  .passthrough()

type Query = z.infer<typeof querySchema>

const rawBodySchema = z.object({}).passthrough()

const NO_MATCH_ID = '00000000-0000-0000-0000-000000000000'

const listFields = [
  'id',
  'organization_id',
  'tenant_id',
  'name',
  'description',
  'manager_user_id',
  'status',
  'current_version_id',
  'created_at',
  'updated_at',
]

export const strategyListItemSchema = z
  .object({
    id: z.string().uuid(),
    name: z.string(),
    description: z.string().nullable(),
    managerUserId: z.string().uuid().nullable(),
    status: strategyStatusSchema,
    currentVersionId: z.string().uuid().nullable(),
    currentVersionNumber: z.number().int().nullable(),
    draftVersionId: z.string().uuid().nullable(),
    draftVersionNumber: z.number().int().nullable(),
    latestVersionStatus: strategyVersionStatusSchema.nullable(),
    organizationId: z.string().uuid().nullable(),
    tenantId: z.string().uuid().nullable(),
    createdAt: z.string().nullable(),
    updatedAt: z.string().nullable(),
  })
  .passthrough()

export type StrategyListItem = z.infer<typeof strategyListItemSchema>

function transformStrategy(item: unknown): StrategyListItem {
  const record = toRecord(item)
  const status = strategyStatusSchema.safeParse(readString(record, 'status'))
  return {
    id: readString(record, 'id') ?? '',
    name: readString(record, 'name') ?? '',
    description: readString(record, 'description'),
    managerUserId: readString(record, 'manager_user_id', 'managerUserId'),
    status: status.success ? status.data : 'active',
    currentVersionId: readString(record, 'current_version_id', 'currentVersionId'),
    currentVersionNumber: null,
    draftVersionId: null,
    draftVersionNumber: null,
    latestVersionStatus: null,
    organizationId: readString(record, 'organization_id', 'organizationId'),
    tenantId: readString(record, 'tenant_id', 'tenantId'),
    createdAt: toIso(record.created_at ?? record.createdAt),
    updatedAt: toIso(record.updated_at ?? record.updatedAt),
  }
}

type ListResult = { items?: unknown[] }

async function attachVersionSummaries(result: ListResult, ctx: CrudCtx): Promise<void> {
  const items = Array.isArray(result.items) ? (result.items as StrategyListItem[]) : []
  const tenantId = ctx.auth?.tenantId ?? null
  if (!items.length || !tenantId) return
  const strategyIds = items.map((item) => item.id).filter((id) => id.length > 0)
  const organizationIds = Array.from(new Set(items.map((item) => item.organizationId).filter((id): id is string => Boolean(id))))
  if (!strategyIds.length || !organizationIds.length) return
  const em = (ctx.container.resolve('em') as EntityManager).fork()
  const versions = await findWithDecryption(
    em,
    BizdevStrategyVersion,
    {
      strategyId: { $in: strategyIds },
      tenantId,
      organizationId: { $in: organizationIds },
      deletedAt: null,
      status: { $in: ['draft', 'published'] },
    },
    { fields: ['id', 'strategyId', 'versionNumber', 'status'] as const },
    { tenantId, organizationId: ctx.selectedOrganizationId ?? organizationIds[0] },
  )
  for (const item of items) {
    const own = versions.filter((version) => version.strategyId === item.id)
    const published = own.find((version) => version.status === 'published') ?? null
    const draft = own.find((version) => version.status === 'draft') ?? null
    item.currentVersionNumber = published?.versionNumber ?? null
    item.draftVersionId = draft?.id ?? null
    item.draftVersionNumber = draft?.versionNumber ?? null
    item.latestVersionStatus = draft ? 'draft' : published ? 'published' : null
  }
}

export const { metadata, GET, POST, PUT, DELETE } = makeCrudRoute({
  metadata: {
    GET: { requireAuth: true, requireFeatures: ['bizdev_playbooks.strategies.view'] },
    POST: { requireAuth: true, requireFeatures: ['bizdev_playbooks.strategies.manage'] },
    PUT: { requireAuth: true, requireFeatures: ['bizdev_playbooks.strategies.manage'] },
    DELETE: { requireAuth: true, requireFeatures: ['bizdev_playbooks.strategies.manage'] },
  },
  orm: {
    entity: BizdevStrategy,
    idField: 'id',
    orgField: 'organizationId',
    tenantField: 'tenantId',
    softDeleteField: 'deletedAt',
  },
  events: strategyCrudEvents,
  indexer: strategyCrudIndexer,
  list: {
    schema: querySchema,
    entityId: STRATEGY_ENTITY_ID,
    fields: listFields,
    sortFieldMap: {
      name: 'name',
      status: 'status',
      createdAt: 'created_at',
      updatedAt: 'updated_at',
    },
    defaultSort: { field: 'updatedAt', dir: 'desc' },
    buildFilters: async (query: Query): Promise<Where<Record<string, unknown>>> => {
      const filters: Record<string, WhereValue> = {}
      if (isIdsParamProvided(query.ids)) {
        const ids = parseIdsParam(query.ids)
        filters.id = ids.length ? { $in: ids } : { $eq: NO_MATCH_ID }
      }
      if (query.id) filters.id = query.id
      if (query.status) filters.status = query.status
      if (query.managerUserId) filters.manager_user_id = query.managerUserId
      if (query.q) {
        const term = `%${escapeLikePattern(query.q)}%`
        Object.assign(filters, { $or: [{ name: { $ilike: term } }, { description: { $ilike: term } }] })
      }
      return filters as Where<Record<string, unknown>>
    },
    transformItem: transformStrategy,
  },
  hooks: {
    afterList: async (result, ctx) => {
      await attachVersionSummaries(result as ListResult, ctx)
    },
  },
  actions: {
    create: {
      commandId: 'bizdev_playbooks.strategy.create',
      schema: rawBodySchema,
      mapInput: ({ parsed }) => parsed,
      response: ({ result }) => {
        const created = result as { strategy: { id: string }; draft: { id: string } }
        return { id: created.strategy.id, draftVersionId: created.draft.id }
      },
      status: 201,
    },
    update: {
      commandId: 'bizdev_playbooks.strategy.update',
      schema: rawBodySchema,
      mapInput: ({ parsed }) => parsed,
      response: () => ({ ok: true }),
    },
    delete: {
      commandId: 'bizdev_playbooks.strategy.delete',
      response: () => ({ ok: true }),
    },
  },
})

export const openApi = createPlaybookCrudOpenApi({
  resourceName: 'Strategy',
  pluralName: 'Strategies',
  querySchema,
  listResponseSchema: createPlaybookPagedListResponseSchema(strategyListItemSchema),
  create: {
    schema: strategyCreateSchema,
    responseSchema: playbookCreatedSchema.extend({ draftVersionId: z.string().uuid() }),
    description: 'Creates a strategy and its first draft version (v1). Weights must sum to 100 and thresholds satisfy 0 < warm < hot ≤ 100.',
  },
  update: {
    schema: strategyUpdateSchema,
    responseSchema: playbookOkSchema,
    description: 'Updates the strategy identity (name, description, manager). Targeting content lives on versions.',
  },
  del: {
    schema: z.object({ id: z.string().uuid() }),
    responseSchema: playbookOkSchema,
    description: 'Soft-deletes a strategy and its versions.',
  },
})
