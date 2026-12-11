import { NextResponse } from 'next/server'
import { z } from 'zod'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { isCrudHttpError, translateCrudErrorBody } from '@open-mercato/shared/lib/crud/errors'
import { getCommandInterceptorHttpRejection } from '@open-mercato/shared/lib/commands/errors'
import { runRouteMutationGuards } from '@open-mercato/shared/lib/crud/route-mutation-guard'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { reportError } from '@open-mercato/telemetry'
import { loadClaimInsight } from '../../../../lib/claimInsight'
import { retryFailedNordisWorkflows } from '../../../../lib/retry'
import { resolveNordisRouteContext } from '../../../../lib/routeContext'

const logger = createLogger('nordis_demo').child({ component: 'claim-retry' })

type RouteContext = { params: Promise<{ id?: string }> }

export const metadata = {
  POST: { requireAuth: true, requireFeatures: ['nordis_demo.claims.process'] },
}

const claimIdSchema = z.string().uuid()

export async function POST(req: Request, ctx: RouteContext) {
  const { translate } = await resolveTranslations()
  try {
    const params = await ctx.params
    const claimId = claimIdSchema.safeParse(params.id)
    if (!claimId.success) {
      return NextResponse.json({ error: translate('nordis_demo.errors.invalidClaimId', 'Invalid claim id') }, { status: 400 })
    }
    const context = await resolveNordisRouteContext(req, translate)
    if (!context.selectedOrganizationId) {
      return NextResponse.json({ error: translate('nordis_demo.errors.organizationRequired', 'Select an organization') }, { status: 400 })
    }
    const insight = await loadClaimInsight(
      context.em.fork(),
      { tenantId: context.tenantId, organizationId: context.selectedOrganizationId },
      claimId.data,
    )
    if (!insight) {
      return NextResponse.json({ error: translate('nordis_demo.errors.claimNotFound', 'Claim not found') }, { status: 404 })
    }
    if (!insight.workflow || insight.workflow.status !== 'FAILED') {
      return NextResponse.json({ error: translate('nordis_demo.errors.nothingToRetry', 'This claim has no failed step to retry') }, { status: 409 })
    }
    const guarded = await runRouteMutationGuards({
      container: context.container,
      req,
      auth: { userId: context.userId, tenantId: context.tenantId, organizationId: context.selectedOrganizationId },
      input: {
        resourceKind: 'nordis_demo.claim_workflow',
        resourceId: claimId.data,
        operation: 'custom',
        mutationPayload: { claimId: claimId.data },
      },
    })
    if (!guarded.ok) return guarded.response
    const results = await retryFailedNordisWorkflows({
      em: context.em.fork(),
      container: context.container,
      tenantId: context.tenantId,
      instanceId: insight.workflow.instanceId,
    })
    await guarded.runAfterSuccess()
    return NextResponse.json({ retried: results.length, status: results[0]?.status ?? null })
  } catch (err) {
    if (isCrudHttpError(err)) return NextResponse.json(translateCrudErrorBody(err.body, translate), { status: err.status })
    const interceptorRejection = getCommandInterceptorHttpRejection(err)
    if (interceptorRejection) return NextResponse.json(interceptorRejection.body, { status: interceptorRejection.status })
    reportError(err, { module: 'nordis_demo', code: 'nordis_demo.claim_retry_failed', logger })
    return NextResponse.json({ error: translate('nordis_demo.errors.retryFailed', 'Could not retry the failed step') }, { status: 500 })
  }
}

const errorSchema = z.object({ error: z.string() })

export const openApi: OpenApiRouteDoc = {
  tag: 'Nordis Demo',
  summary: 'Retry the failed step of a demo claim workflow',
  methods: {
    POST: {
      summary: 'Re-run the failed agent or activity step of the claim handling workflow',
      responses: [{ status: 200, description: 'Step retried', schema: z.object({ retried: z.number(), status: z.string().nullable() }) }],
      errors: [
        { status: 400, description: 'Invalid claim id or missing organization', schema: errorSchema },
        { status: 401, description: 'Unauthorized', schema: errorSchema },
        { status: 404, description: 'Claim not found', schema: errorSchema },
        { status: 409, description: 'No failed step to retry', schema: errorSchema },
      ],
    },
  },
}
