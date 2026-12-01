import { z } from 'zod'
import { makeCrudRoute } from '@open-mercato/shared/lib/crud/factory'
import { isIdsParamProvided, parseIdsParam } from '@open-mercato/shared/lib/crud/ids'
import { escapeLikePattern } from '@open-mercato/shared/lib/db/escapeLikePattern'
import type { Where, WhereValue } from '@open-mercato/shared/lib/query/types'
import { BizdevHook } from '../../data/entities'
import {
  conditionNodeSchema,
  hookChannelSchema,
  hookCreateSchema,
  hookStatusSchema,
  hookUpdateSchema,
  publishedFigureSchema,
  type ConditionNode,
} from '../../data/validators'
import { HOOK_ENTITY_ID, hookCrudEvents, hookCrudIndexer } from '../../commands/shared'
import type { HookUpdateResult } from '../../commands/hooks'
import { readJson, readNumber, readString, readStringArray, toIso, toRecord } from '../../lib/serialization'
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
    sortField: z.enum(['title', 'status', 'priority', 'createdAt', 'updatedAt']).optional(),
    sortDir: z.enum(['asc', 'desc']).optional(),
    status: hookStatusSchema.optional(),
    strategyId: z.string().uuid().optional(),
    globalOnly: z.enum(['true', 'false']).optional(),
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
  'strategy_id',
  'title',
  'case_summary',
  'published_case_url',
  'published_figures',
  'message_template',
  'channels',
  'use_when',
  'dont_use_when',
  'priority',
  'status',
  'went_live_at',
  'went_live_by_user_id',
  'created_at',
  'updated_at',
]

export const hookListItemSchema = z
  .object({
    id: z.string().uuid(),
    strategyId: z.string().uuid().nullable(),
    title: z.string(),
    caseSummary: z.string().nullable(),
    publishedCaseUrl: z.string().nullable(),
    publishedFigures: z.array(publishedFigureSchema),
    messageTemplate: z.string().nullable(),
    channels: z.array(hookChannelSchema),
    useWhen: conditionNodeSchema.nullable(),
    dontUseWhen: conditionNodeSchema.nullable(),
    priority: z.number().int(),
    status: hookStatusSchema,
    wentLiveAt: z.string().nullable(),
    wentLiveByUserId: z.string().uuid().nullable(),
    organizationId: z.string().uuid().nullable(),
    tenantId: z.string().uuid().nullable(),
    createdAt: z.string().nullable(),
    updatedAt: z.string().nullable(),
  })
  .passthrough()

export type HookListItem = z.infer<typeof hookListItemSchema>

function readCondition(record: Record<string, unknown>, ...keys: string[]): ConditionNode | null {
  const parsed = conditionNodeSchema.safeParse(readJson(record, ...keys))
  return parsed.success ? parsed.data : null
}

function transformHook(item: unknown): HookListItem {
  const record = toRecord(item)
  const status = hookStatusSchema.safeParse(readString(record, 'status'))
  const figuresRaw = readJson(record, 'published_figures', 'publishedFigures')
  const figures = Array.isArray(figuresRaw)
    ? figuresRaw.flatMap((entry) => {
        const parsed = publishedFigureSchema.safeParse(entry)
        return parsed.success ? [parsed.data] : []
      })
    : []
  const channels = readStringArray(record, 'channels').flatMap((entry) => {
    const parsed = hookChannelSchema.safeParse(entry)
    return parsed.success ? [parsed.data] : []
  })
  return {
    id: readString(record, 'id') ?? '',
    strategyId: readString(record, 'strategy_id', 'strategyId'),
    title: readString(record, 'title') ?? '',
    caseSummary: readString(record, 'case_summary', 'caseSummary'),
    publishedCaseUrl: readString(record, 'published_case_url', 'publishedCaseUrl'),
    publishedFigures: figures,
    messageTemplate: readString(record, 'message_template', 'messageTemplate'),
    channels,
    useWhen: readCondition(record, 'use_when', 'useWhen'),
    dontUseWhen: readCondition(record, 'dont_use_when', 'dontUseWhen'),
    priority: readNumber(record, 'priority') ?? 0,
    status: status.success ? status.data : 'draft',
    wentLiveAt: toIso(record.went_live_at ?? record.wentLiveAt),
    wentLiveByUserId: readString(record, 'went_live_by_user_id', 'wentLiveByUserId'),
    organizationId: readString(record, 'organization_id', 'organizationId'),
    tenantId: readString(record, 'tenant_id', 'tenantId'),
    createdAt: toIso(record.created_at ?? record.createdAt),
    updatedAt: toIso(record.updated_at ?? record.updatedAt),
  }
}

export const { metadata, GET, POST, PUT, DELETE } = makeCrudRoute({
  metadata: {
    GET: { requireAuth: true, requireFeatures: ['bizdev_playbooks.hooks.view'] },
    POST: { requireAuth: true, requireFeatures: ['bizdev_playbooks.hooks.manage'] },
    PUT: { requireAuth: true, requireFeatures: ['bizdev_playbooks.hooks.manage'] },
    DELETE: { requireAuth: true, requireFeatures: ['bizdev_playbooks.hooks.manage'] },
  },
  orm: {
    entity: BizdevHook,
    idField: 'id',
    orgField: 'organizationId',
    tenantField: 'tenantId',
    softDeleteField: 'deletedAt',
  },
  events: hookCrudEvents,
  indexer: hookCrudIndexer,
  list: {
    schema: querySchema,
    entityId: HOOK_ENTITY_ID,
    fields: listFields,
    sortFieldMap: {
      title: 'title',
      status: 'status',
      priority: 'priority',
      createdAt: 'created_at',
      updatedAt: 'updated_at',
    },
    defaultSort: { field: 'priority', dir: 'desc' },
    buildFilters: async (query: Query): Promise<Where<Record<string, unknown>>> => {
      const filters: Record<string, WhereValue> = {}
      if (isIdsParamProvided(query.ids)) {
        const ids = parseIdsParam(query.ids)
        filters.id = ids.length ? { $in: ids } : { $eq: NO_MATCH_ID }
      }
      if (query.id) filters.id = query.id
      if (query.status) filters.status = query.status
      if (query.globalOnly === 'true') filters.strategy_id = { $eq: null }
      else if (query.strategyId) filters.strategy_id = query.strategyId
      if (query.q) {
        const term = `%${escapeLikePattern(query.q)}%`
        Object.assign(filters, { $or: [{ title: { $ilike: term } }, { case_summary: { $ilike: term } }] })
      }
      return filters as Where<Record<string, unknown>>
    },
    transformItem: transformHook,
  },
  actions: {
    create: {
      commandId: 'bizdev_playbooks.hook.create',
      schema: rawBodySchema,
      mapInput: ({ parsed }) => parsed,
      response: ({ result }) => ({ id: String((result as { id: string }).id) }),
      status: 201,
    },
    update: {
      commandId: 'bizdev_playbooks.hook.update',
      schema: rawBodySchema,
      mapInput: ({ parsed }) => parsed,
      response: ({ result }) => {
        const updated = result as HookUpdateResult
        return { ok: true, status: updated.hook.status, demotedToDraft: updated.demotedToDraft }
      },
    },
    delete: {
      commandId: 'bizdev_playbooks.hook.delete',
      response: () => ({ ok: true }),
    },
  },
})

export const openApi = createPlaybookCrudOpenApi({
  resourceName: 'Hook',
  pluralName: 'Hooks',
  querySchema,
  listResponseSchema: createPlaybookPagedListResponseSchema(hookListItemSchema),
  create: {
    schema: hookCreateSchema,
    responseSchema: playbookCreatedSchema,
    description: 'Creates a draft hook. use_when / dont_use_when are business_rules condition expressions.',
  },
  update: {
    schema: hookUpdateSchema,
    responseSchema: playbookOkSchema.extend({ status: hookStatusSchema, demotedToDraft: z.boolean() }),
    description: 'Updates a hook. Changing the rules or figures of a Live hook sets it back to draft.',
  },
  del: {
    schema: z.object({ id: z.string().uuid() }),
    responseSchema: playbookOkSchema,
    description: 'Soft-deletes a hook that is not Live (409 `hook_live` otherwise).',
  },
})
