import { z } from 'zod'
import { makeCrudRoute } from '@open-mercato/shared/lib/crud/factory'
import { isIdsParamProvided, parseIdsParam } from '@open-mercato/shared/lib/crud/ids'
import type { Where, WhereValue } from '@open-mercato/shared/lib/query/types'
import { BizdevStrategyVersion } from '../../data/entities'
import {
  bandThresholdsSchema,
  strategyTriggerSchema,
  strategyVersionStatusSchema,
  strategyVersionUpdateSchema,
  strategyWeightsSchema,
  targetSeatSchema,
} from '../../data/validators'
import {
  STRATEGY_VERSION_ENTITY_ID,
  strategyVersionCrudEvents,
  strategyVersionCrudIndexer,
} from '../../commands/shared'
import { readJson, readNumber, readString, readStringArray, toIso, toRecord } from '../../lib/serialization'
import { createPlaybookCrudOpenApi, createPlaybookPagedListResponseSchema, playbookOkSchema } from '../openapi'

const querySchema = z
  .object({
    id: z.string().uuid().optional(),
    ids: z.string().optional(),
    strategyId: z.string().uuid().optional(),
    status: strategyVersionStatusSchema.optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(50),
    sortField: z.enum(['versionNumber', 'status', 'publishedAt', 'updatedAt']).optional(),
    sortDir: z.enum(['asc', 'desc']).optional(),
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
  'version_number',
  'status',
  'segment',
  'industries',
  'size_min',
  'size_max',
  'geographies',
  'target_seats',
  'triggers',
  'weights',
  'band_thresholds',
  'confidence_threshold',
  'content_hash',
  'changelog',
  'published_at',
  'published_by_user_id',
  'created_at',
  'updated_at',
]

export const strategyVersionListItemSchema = z
  .object({
    id: z.string().uuid(),
    strategyId: z.string().uuid().nullable(),
    versionNumber: z.number().int(),
    status: strategyVersionStatusSchema,
    segment: z.string(),
    industries: z.array(z.string()),
    sizeMin: z.number().int().nullable(),
    sizeMax: z.number().int().nullable(),
    geographies: z.array(z.string()),
    targetSeats: z.array(targetSeatSchema),
    triggers: z.array(strategyTriggerSchema),
    weights: strategyWeightsSchema.nullable(),
    bandThresholds: bandThresholdsSchema.nullable(),
    confidenceThreshold: z.number(),
    contentHash: z.string().nullable(),
    changelog: z.string().nullable(),
    publishedAt: z.string().nullable(),
    publishedByUserId: z.string().uuid().nullable(),
    organizationId: z.string().uuid().nullable(),
    tenantId: z.string().uuid().nullable(),
    createdAt: z.string().nullable(),
    updatedAt: z.string().nullable(),
  })
  .passthrough()

export type StrategyVersionListItem = z.infer<typeof strategyVersionListItemSchema>

function parseArray<T>(raw: unknown, schema: z.ZodType<T>): T[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((entry) => {
    const parsed = schema.safeParse(entry)
    return parsed.success ? [parsed.data] : []
  })
}

function transformVersion(item: unknown): StrategyVersionListItem {
  const record = toRecord(item)
  const status = strategyVersionStatusSchema.safeParse(readString(record, 'status'))
  const weights = strategyWeightsSchema.safeParse(readJson(record, 'weights'))
  const thresholds = bandThresholdsSchema.safeParse(readJson(record, 'band_thresholds', 'bandThresholds'))
  return {
    id: readString(record, 'id') ?? '',
    strategyId: readString(record, 'strategy_id', 'strategyId'),
    versionNumber: readNumber(record, 'version_number', 'versionNumber') ?? 0,
    status: status.success ? status.data : 'draft',
    segment: readString(record, 'segment') ?? '',
    industries: readStringArray(record, 'industries'),
    sizeMin: readNumber(record, 'size_min', 'sizeMin'),
    sizeMax: readNumber(record, 'size_max', 'sizeMax'),
    geographies: readStringArray(record, 'geographies'),
    targetSeats: parseArray(readJson(record, 'target_seats', 'targetSeats'), targetSeatSchema),
    triggers: parseArray(readJson(record, 'triggers'), strategyTriggerSchema),
    weights: weights.success ? weights.data : null,
    bandThresholds: thresholds.success ? thresholds.data : null,
    confidenceThreshold: readNumber(record, 'confidence_threshold', 'confidenceThreshold') ?? 0.7,
    contentHash: readString(record, 'content_hash', 'contentHash'),
    changelog: readString(record, 'changelog'),
    publishedAt: toIso(record.published_at ?? record.publishedAt),
    publishedByUserId: readString(record, 'published_by_user_id', 'publishedByUserId'),
    organizationId: readString(record, 'organization_id', 'organizationId'),
    tenantId: readString(record, 'tenant_id', 'tenantId'),
    createdAt: toIso(record.created_at ?? record.createdAt),
    updatedAt: toIso(record.updated_at ?? record.updatedAt),
  }
}

const crud = makeCrudRoute({
  metadata: {
    GET: { requireAuth: true, requireFeatures: ['bizdev_playbooks.strategies.view'] },
    PUT: { requireAuth: true, requireFeatures: ['bizdev_playbooks.strategies.manage'] },
  },
  orm: {
    entity: BizdevStrategyVersion,
    idField: 'id',
    orgField: 'organizationId',
    tenantField: 'tenantId',
    softDeleteField: 'deletedAt',
  },
  events: strategyVersionCrudEvents,
  indexer: strategyVersionCrudIndexer,
  list: {
    schema: querySchema,
    entityId: STRATEGY_VERSION_ENTITY_ID,
    fields: listFields,
    sortFieldMap: {
      versionNumber: 'version_number',
      status: 'status',
      publishedAt: 'published_at',
      updatedAt: 'updated_at',
    },
    defaultSort: { field: 'versionNumber', dir: 'desc' },
    buildFilters: async (query: Query): Promise<Where<Record<string, unknown>>> => {
      const filters: Record<string, WhereValue> = {}
      if (isIdsParamProvided(query.ids)) {
        const ids = parseIdsParam(query.ids)
        filters.id = ids.length ? { $in: ids } : { $eq: NO_MATCH_ID }
      }
      if (query.id) filters.id = query.id
      if (query.strategyId) filters.strategy_id = query.strategyId
      if (query.status) filters.status = query.status
      return filters as Where<Record<string, unknown>>
    },
    transformItem: transformVersion,
  },
  actions: {
    update: {
      commandId: 'bizdev_playbooks.strategy_version.update',
      schema: rawBodySchema,
      mapInput: ({ parsed }) => parsed,
      response: () => ({ ok: true }),
    },
  },
})

export const metadata = crud.metadata
export const GET = crud.GET
export const PUT = crud.PUT

export const openApi = createPlaybookCrudOpenApi({
  resourceName: 'StrategyVersion',
  pluralName: 'StrategyVersions',
  querySchema,
  listResponseSchema: createPlaybookPagedListResponseSchema(strategyVersionListItemSchema),
  update: {
    schema: strategyVersionUpdateSchema,
    responseSchema: playbookOkSchema,
    description: 'Updates a draft version. Published and superseded versions are immutable (409 `version_not_draft`).',
  },
})
