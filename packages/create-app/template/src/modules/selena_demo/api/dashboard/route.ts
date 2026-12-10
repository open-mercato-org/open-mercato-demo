import { NextResponse } from 'next/server'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { selenaDashboardSchema } from '../../data/validators'
import { loadSelenaDashboard } from '../../lib/dashboard'
import { runSelenaRoute, selenaErrorSchema } from '../../lib/routeResponses'

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['selena_demo.view'] },
}

export async function GET(req: Request) {
  return runSelenaRoute(req, 'dashboard_failed', async ({ context }) => {
    const dashboard = await loadSelenaDashboard(context.em.fork(), context.tenantId, context.organizationIds)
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
      errors: [{ status: 401, description: 'Unauthorized', schema: selenaErrorSchema }],
    },
  },
}
