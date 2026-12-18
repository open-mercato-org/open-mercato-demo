import { NextResponse } from 'next/server'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { runCrmDemoRoute, crmDemoErrorSchema } from '../../../lib/route'
import { loadState } from '../../../lib/orders'
import { resetDemo, seedDemo } from '../../../lib/seed'

export const metadata = { POST: { requireAuth: true, requireFeatures: ['crm_demo.manage'] } }

export async function POST(req: Request) {
  return runCrmDemoRoute(req, 'runner_seed_failed', async ({ context }) => {
    await seedDemo(context.container, context.scope)
    return NextResponse.json(await loadState(context.em.fork(), context.scope))
  })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'CRM Demo',
  summary: 'Seed the demo pipeline, customers and starting cards',
  methods: {
    POST: { summary: 'Seed the demo pipeline, customers and starting cards', responses: [{ status: 200, description: 'OK' }], errors: [{ status: 401, description: 'Unauthorized', schema: crmDemoErrorSchema }] },
  },
}
