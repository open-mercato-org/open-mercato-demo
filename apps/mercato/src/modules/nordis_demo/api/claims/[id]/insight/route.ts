import { NextResponse } from 'next/server'
import { z } from 'zod'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { isCrudHttpError, translateCrudErrorBody } from '@open-mercato/shared/lib/crud/errors'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { reportError } from '@open-mercato/telemetry'
import { claimInsightResponseSchema } from '../../../../data/validators'
import { loadClaimInsight } from '../../../../lib/claimInsight'
import { findAccessibleClaimOrganizationId } from '../../../../lib/claimData'
import { resolveNordisRouteContext } from '../../../../lib/routeContext'

const logger = createLogger('nordis_demo').child({ component: 'claim-insight' })

type RouteContext = { params: Promise<{ id?: string }> }

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['nordis_demo.view', 'warranty_claims.claim.view'] },
}

const claimIdSchema = z.string().uuid()

export async function GET(req: Request, ctx: RouteContext) {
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
      const claimOrganizationId = await findAccessibleClaimOrganizationId(
        context.em.fork(),
        context.tenantId,
        claimId.data,
        context.allowedOrganizationIds,
      )
      if (claimOrganizationId && claimOrganizationId !== context.selectedOrganizationId) {
        return NextResponse.json(
          {
            error: translate('nordis_demo.errors.claimInOtherOrganization', 'This claim belongs to another company. Switching to it…'),
            code: 'organization_mismatch',
            organizationId: claimOrganizationId,
          },
          { status: 409 },
        )
      }
      return NextResponse.json({ error: translate('nordis_demo.errors.claimNotFound', 'Claim not found') }, { status: 404 })
    }
    return NextResponse.json({ ...insight, viewerUserId: context.userId })
  } catch (err) {
    if (isCrudHttpError(err)) return NextResponse.json(translateCrudErrorBody(err.body, translate), { status: err.status })
    reportError(err, { module: 'nordis_demo', code: 'nordis_demo.claim_insight_failed', logger })
    return NextResponse.json({ error: translate('nordis_demo.errors.insightFailed', 'Could not load the claim insight') }, { status: 500 })
  }
}

const errorSchema = z.object({ error: z.string() })
const organizationMismatchSchema = z.object({ error: z.string(), code: z.literal('organization_mismatch'), organizationId: z.string().uuid() })

export const openApi: OpenApiRouteDoc = {
  tag: 'Nordis Demo',
  summary: 'Claim insight for the claim detail page',
  methods: {
    GET: {
      summary: 'Milestones, evidence, gate result, original e-mail and draft reply for a demo claim',
      responses: [{ status: 200, description: 'Claim insight', schema: claimInsightResponseSchema }],
      errors: [
        { status: 400, description: 'Invalid claim id or missing organization', schema: errorSchema },
        { status: 401, description: 'Unauthorized', schema: errorSchema },
        { status: 404, description: 'Claim not found', schema: errorSchema },
        { status: 409, description: 'Claim belongs to another accessible organization', schema: organizationMismatchSchema },
      ],
    },
  },
}
