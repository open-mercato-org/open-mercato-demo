import { z } from 'zod'
import { makeCrudRoute, type CrudCtx } from '@open-mercato/shared/lib/crud/factory'
import { createCrudOpenApiFactory, createPagedListResponseSchema } from '@open-mercato/shared/lib/openapi/crud'
import { parseScopedCommandInput, resolveCrudRecordId } from '@open-mercato/shared/lib/api/scoped'
import { escapeLikePattern } from '@open-mercato/shared/lib/db/escapeLikePattern'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { LegalCase } from '../../data/entities'
import {
  legalCaseCreateSchema,
  legalCaseItemSchema,
  legalCaseListQuerySchema,
  legalCaseUpdateSchema,
  type LegalCaseItem,
} from '../../data/validators'
import { applyResponsibleLabels, toLegalCaseItem } from '../../lib/caseItems'
import {
  LEGAL_CASE_CREATE_COMMAND_ID,
  LEGAL_CASE_DELETE_COMMAND_ID,
  LEGAL_CASE_ENTITY_ID,
  LEGAL_CASE_UPDATE_COMMAND_ID,
} from '../../lib/constants'

const routeMetadata = {
  GET: { requireAuth: true, requireFeatures: ['legal_review.cases.view'] },
  POST: { requireAuth: true, requireFeatures: ['legal_review.cases.manage'] },
  PUT: { requireAuth: true, requireFeatures: ['legal_review.cases.manage'] },
  DELETE: { requireAuth: true, requireFeatures: ['legal_review.cases.manage'] },
}

export const metadata = routeMetadata

const rawBodySchema = z.object({}).passthrough()

function resolveRequestScope(ctx: CrudCtx): { tenantId: string; organizationId: string } | null {
  const tenantId = ctx.auth?.tenantId ?? null
  const organizationId = ctx.selectedOrganizationId ?? ctx.auth?.orgId ?? null
  return tenantId && organizationId ? { tenantId, organizationId } : null
}

const crud = makeCrudRoute({
  metadata: routeMetadata,
  orm: {
    entity: LegalCase,
    idField: 'id',
    orgField: 'organizationId',
    tenantField: 'tenantId',
    softDeleteField: 'deletedAt',
  },
  events: { module: 'legal_review', entity: 'case', persistent: true },
  list: {
    schema: legalCaseListQuerySchema,
    entityId: LEGAL_CASE_ENTITY_ID,
    fields: [
      'id',
      'reference',
      'title',
      'description',
      'client_company_id',
      'client_name',
      'responsible_user_id',
      'practice_area',
      'status',
      'source_interaction_id',
      'due_at',
      'organization_id',
      'tenant_id',
      'created_at',
      'updated_at',
    ],
    sortFieldMap: {
      reference: 'reference',
      title: 'title',
      clientName: 'client_name',
      status: 'status',
      dueAt: 'due_at',
      createdAt: 'created_at',
      updatedAt: 'updated_at',
    },
    defaultSort: { field: 'created_at', dir: 'desc' },
    buildFilters: async (query) => {
      const filters: Record<string, unknown> = {}
      if (query.id) filters.id = { $eq: query.id }
      if (query.clientCompanyId) filters.client_company_id = { $eq: query.clientCompanyId }
      if (query.sourceInteractionId) filters.source_interaction_id = { $eq: query.sourceInteractionId }
      if (query.status) filters.status = { $eq: query.status }
      if (query.search) filters.title = { $ilike: `%${escapeLikePattern(query.search)}%` }
      return filters
    },
    transformItem: (item: Record<string, unknown>) => toLegalCaseItem(item),
  },
  hooks: {
    afterList: async (payload: { items?: LegalCaseItem[] }, ctx) => {
      const scope = resolveRequestScope(ctx)
      if (!scope || !Array.isArray(payload.items)) return
      payload.items = await applyResponsibleLabels(ctx.container, scope, payload.items)
    },
  },
  actions: {
    create: {
      commandId: LEGAL_CASE_CREATE_COMMAND_ID,
      schema: rawBodySchema,
      mapInput: async ({ raw, ctx }) => {
        const { translate } = await resolveTranslations()
        return parseScopedCommandInput(legalCaseCreateSchema, raw ?? {}, ctx, translate)
      },
      response: ({ result }) => ({ id: result.id, updatedAt: result.updatedAt }),
      status: 201,
    },
    update: {
      commandId: LEGAL_CASE_UPDATE_COMMAND_ID,
      schema: rawBodySchema,
      mapInput: async ({ raw, ctx }) => {
        const { translate } = await resolveTranslations()
        return parseScopedCommandInput(legalCaseUpdateSchema, raw ?? {}, ctx, translate)
      },
      response: ({ result }) => ({ id: result.id, updatedAt: result.updatedAt }),
    },
    delete: {
      commandId: LEGAL_CASE_DELETE_COMMAND_ID,
      schema: rawBodySchema,
      mapInput: async ({ parsed, ctx }) => {
        const { translate } = await resolveTranslations()
        return { id: resolveCrudRecordId(parsed, ctx, translate) }
      },
      response: () => ({ ok: true }),
    },
  },
})

export const GET = crud.GET
export const POST = crud.POST
export const PUT = crud.PUT
export const DELETE = crud.DELETE

const buildLegalReviewCrudOpenApi = createCrudOpenApiFactory({ defaultTag: 'Legal Review' })

const mutationResponseSchema = z.object({
  id: z.string().uuid(),
  updatedAt: z.string().nullable(),
})

const createBodySchema = legalCaseCreateSchema.omit({ tenantId: true, organizationId: true })
const updateBodySchema = legalCaseUpdateSchema.omit({ tenantId: true, organizationId: true })

export const openApi = buildLegalReviewCrudOpenApi({
  resourceName: 'Legal case',
  querySchema: legalCaseListQuerySchema,
  listResponseSchema: createPagedListResponseSchema(legalCaseItemSchema),
  create: {
    schema: createBodySchema,
    responseSchema: mutationResponseSchema,
    description: 'Creates a legal case for a CRM client company. Undoable command.',
  },
  update: {
    schema: updateBodySchema,
    responseSchema: mutationResponseSchema,
    description: 'Updates a legal case. Honors optimistic locking on updatedAt. Undoable command.',
  },
  del: {
    schema: z.object({ id: z.string().uuid() }),
    responseSchema: z.object({ ok: z.literal(true) }),
    description: 'Soft-deletes a legal case. Undoable command.',
  },
})
