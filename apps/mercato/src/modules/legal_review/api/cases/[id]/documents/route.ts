import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { EntityManager } from '@mikro-orm/postgresql'
import type { CommandBus } from '@open-mercato/shared/lib/commands'
import { notFound } from '@open-mercato/shared/lib/crud/errors'
import { runRouteMutationGuards } from '@open-mercato/shared/lib/crud/route-mutation-guard'
import { findOneWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { readJsonSafe } from '@open-mercato/shared/lib/http/readJsonSafe'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import type { AttachDocumentResult } from '../../../../commands/cases'
import { LegalCase } from '../../../../data/entities'
import {
  legalCaseAttachDocumentSchema,
  legalCaseDocumentItemSchema,
  type LegalCaseAttachDocumentInput,
} from '../../../../data/validators'
import { createDocumentsLoaders, listCaseDocuments } from '../../../../lib/caseDocuments'
import { LEGAL_CASE_ATTACH_DOCUMENT_COMMAND_ID } from '../../../../lib/constants'
import { loadMeeting, type MeetingRef } from '../../../../lib/crm'
import {
  readRouteParam,
  resolveLegalReviewRouteContext,
  toErrorResponse,
  withOperationMetadata,
} from '../../../../lib/routeSupport'

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['legal_review.cases.view', 'legal_review.matters.view'] },
  POST: { requireAuth: true, requireFeatures: ['legal_review.cases.manage', 'legal_review.matters.manage'] },
}

type RbacService = {
  userHasAllFeatures: (userId: string, required: string[], scope: { tenantId: string; organizationId: string }) => Promise<boolean>
}

const MEETING_VIEW_FEATURE = 'customers.interactions.view'

type RouteContext = { params: Promise<Record<string, string>> | Record<string, string> }

const attachBodySchema = legalCaseAttachDocumentSchema.omit({ tenantId: true, organizationId: true, caseId: true })

async function requireCaseId(context: RouteContext): Promise<string> {
  const caseId = await readRouteParam(context, 'id')
  if (caseId) return caseId
  const { translate } = await resolveTranslations()
  throw notFound(translate('legal_review.cases.errors.notFound', 'Legal case not found.'))
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const caseId = await requireCaseId(context)
    const { container, auth, scope } = await resolveLegalReviewRouteContext(request)
    const em = container.resolve<EntityManager>('em').fork()
    const legalCase = await findOneWithDecryption(
      em,
      LegalCase,
      { id: caseId, tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null },
      { fields: ['id', 'sourceInteractionId'] },
      scope,
    )
    if (!legalCase) {
      const { translate } = await resolveTranslations()
      throw notFound(translate('legal_review.cases.errors.notFound', 'Legal case not found.'))
    }
    const items = await listCaseDocuments(em, scope, caseId, createDocumentsLoaders(em, scope))
    let meeting: MeetingRef | null = null
    if (legalCase.sourceInteractionId && auth.sub) {
      const rbac = container.resolve<RbacService>('rbacService')
      const canViewMeetings = await rbac.userHasAllFeatures(auth.sub, [MEETING_VIEW_FEATURE], scope)
      if (canViewMeetings) meeting = await loadMeeting(em, scope, legalCase.sourceInteractionId)
    }
    return NextResponse.json({ items, meeting })
  } catch (error) {
    return toErrorResponse(error, 'legal_review.case_documents_list_failed')
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const caseId = await requireCaseId(context)
    const { container, auth, scope, commandContext } = await resolveLegalReviewRouteContext(request)
    const body = attachBodySchema.parse(await readJsonSafe<Record<string, unknown>>(request, {}))
    const input: LegalCaseAttachDocumentInput = { ...body, ...scope, caseId }
    const guard = await runRouteMutationGuards({
      container,
      req: request,
      auth: { tenantId: scope.tenantId, organizationId: scope.organizationId, userId: auth.sub ?? '' },
      input: { resourceKind: 'legal_review.case', resourceId: caseId, operation: 'custom', mutationPayload: input },
      legacyOperation: 'custom',
    })
    if (!guard.ok) return guard.response
    const commandBus = container.resolve<CommandBus>('commandBus')
    const { result, logEntry } = await commandBus.execute<LegalCaseAttachDocumentInput, AttachDocumentResult>(
      LEGAL_CASE_ATTACH_DOCUMENT_COMMAND_ID,
      { input, ctx: commandContext },
    )
    await guard.runAfterSuccess()
    return withOperationMetadata(
      NextResponse.json({ id: result.matterId, matterId: result.matterId, updatedAt: result.updatedAt }, { status: 201 }),
      logEntry,
      { resourceKind: 'legal_review.matter', resourceId: result.matterId },
    )
  } catch (error) {
    return toErrorResponse(error, 'legal_review.case_attach_document_failed')
  }
}

const errorSchema = z.object({ error: z.string() })

export const openApi: OpenApiRouteDoc = {
  tag: 'Legal Review',
  summary: 'Documents of a legal case',
  methods: {
    GET: {
      summary: 'List the documents attached to a legal case',
      description: 'Returns each attached document with its matter stage and the latest review finding counts.',
      responses: [
        {
          status: 200,
          description: 'Case documents and the source meeting (when the caller may view CRM interactions)',
          schema: z.object({
            items: z.array(legalCaseDocumentItemSchema),
            meeting: z
              .object({
                id: z.string().uuid(),
                title: z.string().nullable(),
                interactionType: z.string(),
                scheduledAt: z.string().nullable(),
                clientCompanyId: z.string().uuid().nullable(),
              })
              .nullable(),
          }),
        },
      ],
      errors: [{ status: 404, description: 'Case not found', schema: errorSchema }],
    },
    POST: {
      summary: 'Attach a document to a legal case',
      description: 'Creates a legal matter linked to the case. The AI review is not started automatically.',
      requestBody: { contentType: 'application/json', schema: attachBodySchema },
      responses: [
        { status: 201, description: 'Document attached', schema: z.object({ id: z.string().uuid(), matterId: z.string().uuid(), updatedAt: z.string() }) },
      ],
      errors: [
        { status: 400, description: 'Validation failed', schema: errorSchema },
        { status: 404, description: 'Case not found', schema: errorSchema },
        { status: 409, description: 'Document already attached', schema: errorSchema },
      ],
    },
  },
}
