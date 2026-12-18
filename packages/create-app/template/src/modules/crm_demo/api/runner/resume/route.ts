import { NextResponse } from 'next/server'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { runCrmDemoRoute, crmDemoErrorSchema } from '../../../lib/route'
import { loadState, setPaused, stepAll, tick } from '../../../lib/orders'

export const metadata = { POST: { requireAuth: true, requireFeatures: ['crm_demo.manage'] } }

export async function POST(req: Request) {
  return runCrmDemoRoute(req, 'runner_resume_failed', async ({ context }) => {
    await setPaused(context.container, context.scope, false)
    return NextResponse.json(await loadState(context.em.fork(), context.scope))
  })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'CRM Demo',
  summary: 'Resume all orders',
  methods: {
    POST: { summary: 'Resume all orders', responses: [{ status: 200, description: 'OK' }], errors: [{ status: 401, description: 'Unauthorized', schema: crmDemoErrorSchema }] },
  },
}
