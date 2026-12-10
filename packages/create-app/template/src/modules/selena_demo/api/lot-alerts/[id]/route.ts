import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { selenaLotAlertViewSchema } from '../../../data/validators'
import { findLotAlertById } from '../../../lib/lotAlerts'
import { loadLotAlertView } from '../../../lib/lotAlertData'
import { runSelenaRoute, selenaErrorSchema, selenaJsonError } from '../../../lib/routeResponses'

type RouteContext = { params: Promise<{ id?: string }> }

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['selena_demo.view'] },
}

const alertIdSchema = z.string().uuid()

export async function GET(req: Request, routeCtx: RouteContext) {
  return runSelenaRoute(req, 'lot_alert_failed', async ({ context, translate }) => {
    const params = await routeCtx.params
    const alertId = alertIdSchema.safeParse(params.id)
    if (!alertId.success) return selenaJsonError(translate('selena_demo.errors.invalidAlertId', 'Invalid alert id'), 400)
    const em = context.em.fork()
    const record = await findLotAlertById(em, context.tenantId, alertId.data)
    if (!record) return selenaJsonError(translate('selena_demo.errors.alertNotFound', 'Lot alert not found'), 404)
    const view = await loadLotAlertView(em, context.tenantId, record)
    const allowed = context.organizationIds ? new Set(context.organizationIds) : null
    return NextResponse.json({
      ...view,
      claims: allowed ? view.claims.filter((claim) => allowed.has(claim.organizationId)) : view.claims,
      viewerUserId: context.userId,
      viewerOrganizationId: context.selectedOrganizationId,
    })
  })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'Selena Demo',
  summary: 'Lot quality alert detail',
  methods: {
    GET: {
      summary: 'Milestones, linked claims, researcher summary, proposed actions and QA decisions of a lot quality alert',
      responses: [{ status: 200, description: 'Lot quality alert', schema: selenaLotAlertViewSchema }],
      errors: [
        { status: 400, description: 'Invalid alert id', schema: selenaErrorSchema },
        { status: 401, description: 'Unauthorized', schema: selenaErrorSchema },
        { status: 404, description: 'Alert not found', schema: selenaErrorSchema },
      ],
    },
  },
}
