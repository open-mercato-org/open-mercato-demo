import { NextResponse } from 'next/server'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { runCrmDemoRoute, crmDemoErrorSchema } from '../../lib/route'
import { loadState } from '../../lib/orders'

export const metadata = { GET: { requireAuth: true, requireFeatures: ['crm_demo.view'] } }

export async function GET(req: Request) {
  return runCrmDemoRoute(req, 'state_failed', async ({ context }) => NextResponse.json(await loadState(context.em, context.scope)))
}

export const openApi: OpenApiRouteDoc = {
  tag: 'CRM Demo',
  summary: 'Demo state',
  methods: {
    GET: { summary: 'Board state, counters and order summaries', responses: [{ status: 200, description: 'OK' }], errors: [{ status: 401, description: 'Unauthorized', schema: crmDemoErrorSchema }] },
  },
}
