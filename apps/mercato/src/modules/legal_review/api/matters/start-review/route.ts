import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { CommandBus } from '@open-mercato/shared/lib/commands'
import { runRouteMutationGuards } from '@open-mercato/shared/lib/crud/route-mutation-guard'
import { readJsonSafe } from '@open-mercato/shared/lib/http/readJsonSafe'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { legalMatterStartReviewSchema, type LegalMatterStartReviewInput } from '../../../data/validators'
import { LEGAL_MATTER_START_REVIEW_COMMAND_ID } from '../../../lib/constants'
import { resolveLegalReviewRouteContext, toErrorResponse } from '../../../lib/routeSupport'
import type { StartNdaReviewResult } from '../../../lib/startReview'

export const metadata = {
  POST: { requireAuth: true, requireFeatures: ['legal_review.matters.manage'] },
}

const bodySchema = legalMatterStartReviewSchema.pick({ matterId: true })

export async function POST(request: Request) {
  try {
    const { container, auth, scope, commandContext } = await resolveLegalReviewRouteContext(request)
    const body = bodySchema.parse(await readJsonSafe<Record<string, unknown>>(request, {}))
    const input: LegalMatterStartReviewInput = { ...scope, matterId: body.matterId }
    const guard = await runRouteMutationGuards({
      container,
      req: request,
      auth: { tenantId: scope.tenantId, organizationId: scope.organizationId, userId: auth.sub ?? '' },
      input: { resourceKind: 'legal_review.matter', resourceId: body.matterId, operation: 'custom', mutationPayload: input },
      legacyOperation: 'custom',
    })
    if (!guard.ok) return guard.response
    const commandBus = container.resolve<CommandBus>('commandBus')
    const { result } = await commandBus.execute<LegalMatterStartReviewInput, StartNdaReviewResult>(
      LEGAL_MATTER_START_REVIEW_COMMAND_ID,
      { input, ctx: commandContext },
    )
    await guard.runAfterSuccess()
    return NextResponse.json(
      result.started
        ? { started: true, instanceId: result.instanceId }
        : { started: false, reason: result.reason },
      { status: 202 },
    )
  } catch (error) {
    return toErrorResponse(error, 'legal_review.start_review_failed')
  }
}

const errorSchema = z.object({ error: z.string() })

export const openApi: OpenApiRouteDoc = {
  tag: 'Legal Review',
  summary: 'Start the AI review of a legal matter',
  methods: {
    POST: {
      summary: 'Run the AI review for a matter',
      description:
        'Starts the NDA review workflow for the matter document (correlation key legal_review:<documentId>). Skips when a run is already active.',
      requestBody: { contentType: 'application/json', schema: bodySchema },
      responses: [
        {
          status: 202,
          description: 'Review started or skipped',
          schema: z.object({ started: z.boolean(), instanceId: z.string().uuid().optional(), reason: z.string().optional() }),
        },
      ],
      errors: [
        { status: 400, description: 'Validation failed', schema: errorSchema },
        { status: 404, description: 'Matter not found', schema: errorSchema },
      ],
    },
  },
}
