import { NextResponse } from 'next/server'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { selenaDashboardSchema } from '../../data/validators'
import { loadSelenaDashboard } from '../../lib/dashboard'
import { runSelenaRoute, selenaErrorSchema } from '../../lib/routeResponses'
import { requireSelenaDemoTenant } from '../../lib/routeContext'

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['selena_demo.view'] },
}

export async function GET(req: Request) {
  return runSelenaRoute(req, 'dashboard_failed', async ({ context, translate }) => {
    await requireSelenaDemoTenant(context, translate)
    const dashboard = await loadSelenaDashboard(context.em.fork(), context.tenantId, context.allowedOrganizationIds)
    return NextResponse.json(dashboard)
  })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'Selena Demo',
  summary: 'Claim handling dashboard (demo data)',
  methods: {
    GET: {
      summary: 'KPIs for the demo claim handling dashboard: decision time, application-error share, avoided credit notes, goodwill offers, lot alerts',
      responses: [{ status: 200, description: 'Dashboard KPIs', schema: selenaDashboardSchema }],
      errors: [
        { status: 401, description: 'Unauthorized', schema: selenaErrorSchema },
        { status: 409, description: 'Not signed in to the Selena Demo tenant', schema: selenaErrorSchema },
      ],
    },
  },
}
