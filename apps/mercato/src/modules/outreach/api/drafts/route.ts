import { z } from 'zod'
import { makeCrudRoute } from '@open-mercato/shared/lib/crud/factory'
import { parseCommaSeparatedList } from '@open-mercato/shared/lib/string'
import type { Where, WhereValue } from '@open-mercato/shared/lib/query/types'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { OutreachDraft } from '../../data/entities'
import { DRAFT_ENTITY_ID, DRAFT_STATUSES } from '../../data/constants'
import { draftCreateSchema, draftListQuerySchema, draftUpdateSchema, type DraftListQuery } from '../../data/validators'
import { draftCrudEvents, draftCrudIndexer, type DraftCreateResult } from '../../commands/drafts'
import { toIsoTimestamp, toJsonValue, toStringArray, toStringOrNull } from '../../lib/rowMapping'
import { createOutreachCrudOpenApi, createOutreachPagedListResponseSchema, draftListItemSchema, outreachOkSchema } from '../openapi'

const rawBodySchema = z.object({}).passthrough()

type DraftRow = Record<string, unknown>

const FIELDS = [
  'id',
  'prospect_id',
  'customer_person_id',
  'hook_id',
  'hook_title',
  'hook_match_reason',
  'channel',
  'subject',
  'body',
  'original_body',
  'char_count',
  'status',
  'facts_used',
  'figures_used',
  'origin',
  'agent_run_id',
  'edited',
  'approved_by_user_id',
  'approved_at',
  'superseded_reason',
  'tenant_id',
  'organization_id',
  'created_at',
  'updated_at',
]

function parseStatuses(value: string | undefined): string[] {
  const allowed = new Set<string>(DRAFT_STATUSES)
  return parseCommaSeparatedList(value).filter((status) => allowed.has(status))
}

export const { metadata, GET, POST, PUT } = makeCrudRoute({
  metadata: {
    GET: { requireAuth: true, requireFeatures: ['outreach.view'] },
    POST: { requireAuth: true, requireFeatures: ['outreach.drafts.create'] },
    PUT: { requireAuth: true, requireFeatures: ['outreach.drafts.manage'] },
  },
  orm: {
    entity: OutreachDraft,
    idField: 'id',
    orgField: 'organizationId',
    tenantField: 'tenantId',
    softDeleteField: 'deletedAt',
  },
  events: draftCrudEvents,
  indexer: draftCrudIndexer,
  list: {
    schema: draftListQuerySchema,
    entityId: DRAFT_ENTITY_ID,
    fields: FIELDS,
    sortFieldMap: { createdAt: 'created_at', updatedAt: 'updated_at', status: 'status', channel: 'channel' },
    buildFilters: async (query: DraftListQuery): Promise<Where<Record<string, unknown>>> => {
      const filters: Where<Record<string, unknown>> = {}
      const target = filters as Record<string, WhereValue>
      const ids = parseCommaSeparatedList(query.ids)
      if (ids.length > 0) target.id = { $in: ids }
      if (query.id) target.id = query.id
      if (query.prospectId) target.prospect_id = query.prospectId
      if (query.customerPersonId) target.customer_person_id = query.customerPersonId
      if (query.hookId) target.hook_id = query.hookId
      if (query.channel) target.channel = query.channel
      const statuses = parseStatuses(query.status)
      if (statuses.length === 1) target.status = statuses[0]
      else if (statuses.length > 1) target.status = { $in: statuses }
      return filters
    },
    transformItem: (item: DraftRow) => ({
      id: String(item.id),
      prospectId: String(item.prospect_id),
      customerPersonId: String(item.customer_person_id),
      hookId: String(item.hook_id),
      hookTitle: toStringOrNull(item.hook_title),
      hookMatchReason: toJsonValue(item.hook_match_reason, null),
      channel: String(item.channel),
      subject: toStringOrNull(item.subject),
      body: typeof item.body === 'string' ? item.body : '',
      originalBody: toStringOrNull(item.original_body),
      charCount: Number(item.char_count ?? 0),
      status: String(item.status),
      factsUsed: toStringArray(item.facts_used),
      figuresUsed: toJsonValue(item.figures_used, []),
      origin: String(item.origin),
      agentRunId: toStringOrNull(item.agent_run_id),
      edited: item.edited === true || item.edited === 'true',
      approvedByUserId: toStringOrNull(item.approved_by_user_id),
      approvedAt: toIsoTimestamp(item.approved_at),
      supersededReason: toStringOrNull(item.superseded_reason),
      createdAt: toIsoTimestamp(item.created_at),
      updatedAt: toIsoTimestamp(item.updated_at),
    }),
  },
  actions: {
    create: {
      commandId: 'outreach.draft.create',
      schema: rawBodySchema,
      mapInput: ({ parsed }) => parsed,
      response: ({ result }) => {
        const created = result as DraftCreateResult
        return { id: String(created.id), supersededIds: created.supersededIds }
      },
      status: 201,
    },
    update: {
      commandId: 'outreach.draft.update',
      schema: rawBodySchema,
      mapInput: ({ parsed }) => parsed,
      response: () => ({ ok: true }),
    },
  },
})

export const openApi: OpenApiRouteDoc = createOutreachCrudOpenApi({
  resourceName: 'Outreach draft',
  pluralName: 'Outreach drafts',
  querySchema: draftListQuerySchema,
  listResponseSchema: createOutreachPagedListResponseSchema(draftListItemSchema),
  create: {
    schema: draftCreateSchema,
    description:
      'Creates a message draft (status `pending_approval`) for one prospect and channel and supersedes the previous active draft on that channel. Runs every guard: 409 `prospect_on_hold` / `connection_pending`; 422 `text_limit` (count vs channel limit, never truncated), `hook_not_live`, `draft_requires_confirmed_facts`, `hook_no_longer_matches` (matcher re-run), `unlabelled_number`.',
    responseSchema: z.object({ id: z.string().uuid(), supersededIds: z.array(z.string().uuid()) }),
  },
  update: {
    schema: draftUpdateSchema,
    description:
      'Edits a draft that is still `pending_approval` (subject, body, facts). Keeps the first version in `originalBody` and sets `edited`. Re-runs the guards (except the matcher). Honors the optimistic-lock header.',
    responseSchema: outreachOkSchema,
  },
})
