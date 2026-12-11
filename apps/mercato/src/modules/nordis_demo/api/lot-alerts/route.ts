import { NextResponse } from 'next/server'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { nordisLotAlertListSchema } from '../../data/validators'
import { listLotAlerts } from '../../lib/lotAlerts'
import { runNordisRoute, nordisErrorSchema } from '../../lib/routeResponses'

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['nordis_demo.view'] },
}

export async function GET(req: Request) {
  return runNordisRoute(req, 'lot_alerts_failed', async ({ context }) => {
    const alerts = await listLotAlerts(context.em.fork(), context.tenantId)
    return NextResponse.json({
      items: alerts.map((alert) => ({
        alertId: alert.alertId,
        lotNumber: alert.lotNumber,
        status: alert.status,
        detectedAt: alert.detectedAt,
        claimCount: alert.claimIds.length,
        countries: alert.countries,
      })),
    })
  })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'Nordis Demo',
  summary: 'Lot quality alerts',
  methods: {
    GET: {
      summary: 'List lot quality alerts raised by the cluster rule',
      responses: [{ status: 200, description: 'Lot quality alerts', schema: nordisLotAlertListSchema }],
      errors: [{ status: 401, description: 'Unauthorized', schema: nordisErrorSchema }],
    },
  },
}
