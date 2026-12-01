import { z } from 'zod'
import { makeCrudRoute } from '@open-mercato/shared/lib/crud/factory'
import { parseCommaSeparatedList } from '@open-mercato/shared/lib/string'
import type { Where, WhereValue } from '@open-mercato/shared/lib/query/types'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { OutreachTouch } from '../../data/entities'
import { TOUCH_ENTITY_ID } from '../../data/constants'
import { touchListQuerySchema, touchLogSchema, type TouchListQuery } from '../../data/validators'
import { touchCrudEvents, touchCrudIndexer, type TouchLogResult } from '../../commands/touches'
import { toIsoTimestamp, toStringOrNull } from '../../lib/rowMapping'
import { createOutreachCrudOpenApi, createOutreachPagedListResponseSchema, touchListItemSchema } from '../openapi'

const rawBodySchema = z.object({}).passthrough()

type TouchRow = Record<string, unknown>

export const { metadata, GET, POST } = makeCrudRoute({
  metadata: {
    GET: { requireAuth: true, requireFeatures: ['outreach.view'] },
    POST: { requireAuth: true, requireFeatures: ['outreach.touches.log'] },
  },
  orm: {
    entity: OutreachTouch,
    idField: 'id',
    orgField: 'organizationId',
    tenantField: 'tenantId',
    softDeleteField: 'deletedAt',
  },
  events: touchCrudEvents,
  indexer: touchCrudIndexer,
  list: {
    schema: touchListQuerySchema,
    entityId: TOUCH_ENTITY_ID,
    fields: [
      'id',
      'prospect_id',
      'customer_person_id',
      'customer_company_id',
      'draft_id',
      'channel',
      'action',
      'outcome',
      'outcome_at',
      'sender_user_id',
      'owner_user_id',
      'occurred_at',
      'text',
      'note',
      'follow_up_due_at',
      'customer_interaction_id',
      'tenant_id',
      'organization_id',
      'created_at',
      'updated_at',
    ],
    sortFieldMap: { occurredAt: 'occurred_at', createdAt: 'created_at', updatedAt: 'updated_at' },
    buildFilters: async (query: TouchListQuery): Promise<Where<Record<string, unknown>>> => {
      const filters: Where<Record<string, unknown>> = {}
      const target = filters as Record<string, WhereValue>
      const ids = parseCommaSeparatedList(query.ids)
      if (ids.length > 0) target.id = { $in: ids }
      if (query.id) target.id = query.id
      if (query.prospectId) target.prospect_id = query.prospectId
      if (query.customerPersonId) target.customer_person_id = query.customerPersonId
      if (query.draftId) target.draft_id = query.draftId
      if (query.action) target.action = query.action
      if (query.outcome) target.outcome = query.outcome
      return filters
    },
    transformItem: (item: TouchRow) => ({
      id: String(item.id),
      prospectId: String(item.prospect_id),
      customerPersonId: String(item.customer_person_id),
      customerCompanyId: toStringOrNull(item.customer_company_id),
      draftId: toStringOrNull(item.draft_id),
      channel: String(item.channel),
      action: String(item.action),
      outcome: String(item.outcome),
      outcomeAt: toIsoTimestamp(item.outcome_at),
      senderUserId: String(item.sender_user_id),
      ownerUserId: toStringOrNull(item.owner_user_id),
      occurredAt: toIsoTimestamp(item.occurred_at),
      text: toStringOrNull(item.text),
      note: toStringOrNull(item.note),
      followUpDueAt: toIsoTimestamp(item.follow_up_due_at),
      customerInteractionId: toStringOrNull(item.customer_interaction_id),
      createdAt: toIsoTimestamp(item.created_at),
      updatedAt: toIsoTimestamp(item.updated_at),
    }),
  },
  actions: {
    create: {
      commandId: 'outreach.touch.log',
      schema: rawBodySchema,
      mapInput: ({ parsed }) => parsed,
      response: ({ result }) => {
        const logged = result as TouchLogResult
        return { id: String(logged.id), outreachState: logged.outreachState, customerInteractionId: logged.customerInteractionId }
      },
      status: 201,
    },
  },
})

export const openApi: OpenApiRouteDoc = createOutreachCrudOpenApi({
  resourceName: 'Outreach touch',
  pluralName: 'Outreach touches',
  querySchema: touchListQuerySchema,
  listResponseSchema: createOutreachPagedListResponseSchema(touchListItemSchema),
  create: {
    schema: touchLogSchema,
    description:
      'Logs a touch the owner or operator performed outside the app ("Log as sent"). Marks the linked approved draft `sent`, mirrors the touch into the CRM timeline (interaction type `outreach`), sets the follow-up due date (+10 days for messages and follow-ups) and moves the prospect outreach state. 409 `connection_pending` while a connection request awaits its outcome; 403 for anyone but the owner or operator.',
    responseSchema: z.object({
      id: z.string().uuid(),
      outreachState: z.string().nullable(),
      customerInteractionId: z.string().uuid().nullable(),
    }),
  },
})
