import { NextResponse } from 'next/server'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { runCrmDemoRoute, crmDemoErrorSchema } from '../../../lib/route'
import { loadState, setPaused, stepAll, tick } from '../../../lib/orders'

export const metadata = { POST: { requireAuth: true, requireFeatures: ['crm_demo.manage'] } }

export async function POST(req: Request) {
  return runCrmDemoRoute(req, 'runner_step_failed', async ({ context }) => {
    await stepAll(context.container, context.scope)
    return NextResponse.json(await loadState(context.em.fork(), context.scope))
  })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'CRM Demo',
  summary: 'Move every active order one step and stay paused',
  methods: {
    POST: { summary: 'Move every active order one step and stay paused', responses: [{ status: 200, description: 'OK' }], errors: [{ status: 401, description: 'Unauthorized', schema: crmDemoErrorSchema }] },
  },
}
