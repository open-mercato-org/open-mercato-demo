import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { selenaTraceSummarySchema } from '../../../../data/validators'
import { loadClaimTraceSummary } from '../../../../lib/claimAudit'
import { resolveClaimOrganizationId, runSelenaRoute, selenaErrorSchema, selenaJsonError } from '../../../../lib/routeResponses'

type RouteContext = { params: Promise<{ id?: string }> }

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['selena_demo.view', 'warranty_claims.claim.view'] },
}

const claimIdSchema = z.string().uuid()

export async function GET(req: Request, routeCtx: RouteContext) {
  return runSelenaRoute(req, 'claim_traces_failed', async ({ context, translate }) => {
    const params = await routeCtx.params
    const claimId = claimIdSchema.safeParse(params.id)
    if (!claimId.success) return selenaJsonError(translate('selena_demo.errors.invalidClaimId', 'Invalid claim id'), 400)
    const organizationId = await resolveClaimOrganizationId(context, claimId.data)
    if (!organizationId) return selenaJsonError(translate('selena_demo.errors.claimNotFound', 'Claim not found'), 404)
    const result = await loadClaimTraceSummary(context.em.fork(), { tenantId: context.tenantId, organizationId }, claimId.data)
    if (!result) return selenaJsonError(translate('selena_demo.errors.claimNotFound', 'Claim not found'), 404)
    return NextResponse.json(result)
  })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'Selena Demo',
  summary: 'Business trace summary of a demo claim',
  methods: {
    GET: {
      summary: 'Agent runs of the claim with the tools they checked, what they proposed, and a link to the full trace',
      responses: [{ status: 200, description: 'Business trace summary of a demo claim', schema: selenaTraceSummarySchema }],
      errors: [
        { status: 400, description: 'Invalid claim id', schema: selenaErrorSchema },
        { status: 401, description: 'Unauthorized', schema: selenaErrorSchema },
        { status: 404, description: 'Claim not found', schema: selenaErrorSchema },
      ],
    },
  },
}
