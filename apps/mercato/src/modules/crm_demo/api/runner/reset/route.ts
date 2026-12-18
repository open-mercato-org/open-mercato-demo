import { NextResponse } from 'next/server'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { runCrmDemoRoute, crmDemoErrorSchema } from '../../../lib/route'
import { loadState } from '../../../lib/orders'
import { resetDemo, seedDemo } from '../../../lib/seed'

export const metadata = { POST: { requireAuth: true, requireFeatures: ['crm_demo.manage'] } }

export async function POST(req: Request) {
  return runCrmDemoRoute(req, 'runner_reset_failed', async ({ context }) => {
    await resetDemo(context.container, context.scope)
    return NextResponse.json(await loadState(context.em.fork(), context.scope))
  })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'CRM Demo',
  summary: 'Reset the demo to the six starting cards',
  methods: {
    POST: { summary: 'Reset the demo to the six starting cards', responses: [{ status: 200, description: 'OK' }], errors: [{ status: 401, description: 'Unauthorized', schema: crmDemoErrorSchema }] },
  },
}
