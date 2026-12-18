import { NextResponse } from 'next/server'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { runCrmDemoRoute, crmDemoErrorSchema } from '../../../lib/route'
import { loadState, setPaused, stepAll, tick } from '../../../lib/orders'

export const metadata = { POST: { requireAuth: true, requireFeatures: ['crm_demo.view'] } }

export async function POST(req: Request) {
  return runCrmDemoRoute(req, 'runner_tick_failed', async ({ context }) => {
    await tick(context.container, context.scope)
    return NextResponse.json(await loadState(context.em.fork(), context.scope))
  })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'CRM Demo',
  summary: 'Advance processing orders by elapsed time',
  methods: {
    POST: { summary: 'Advance processing orders by elapsed time', responses: [{ status: 200, description: 'OK' }], errors: [{ status: 401, description: 'Unauthorized', schema: crmDemoErrorSchema }] },
  },
}
