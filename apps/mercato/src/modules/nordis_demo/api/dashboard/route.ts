import { NextResponse } from 'next/server'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { nordisDashboardSchema } from '../../data/validators'
import { loadNordisDashboard } from '../../lib/dashboard'
import { runNordisRoute, nordisErrorSchema } from '../../lib/routeResponses'
import { requireNordisDemoTenant } from '../../lib/routeContext'

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['nordis_demo.view'] },
}

export async function GET(req: Request) {
  return runNordisRoute(req, 'dashboard_failed', async ({ context, translate }) => {
    await requireNordisDemoTenant(context, translate)
    const dashboard = await loadNordisDashboard(context.em.fork(), context.tenantId, context.allowedOrganizationIds)
    return NextResponse.json(dashboard)
  })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'Nordis Demo',
  summary: 'Claim handling dashboard (demo data)',
  methods: {
    GET: {
      summary: 'KPIs for the demo claim handling dashboard: decision time, application-error share, avoided credit notes, goodwill offers, lot alerts',
      responses: [{ status: 200, description: 'Dashboard KPIs', schema: nordisDashboardSchema }],
      errors: [
        { status: 401, description: 'Unauthorized', schema: nordisErrorSchema },
        { status: 409, description: 'Not signed in to the Nordis Demo tenant', schema: nordisErrorSchema },
      ],
    },
  },
}
