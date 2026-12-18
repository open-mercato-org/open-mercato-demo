import { NextResponse } from 'next/server'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { runCrmDemoRoute, crmDemoErrorSchema } from '../../lib/route'
import { createGeneratedOrder, loadState, toSummary } from '../../lib/orders'
import { seedDemo } from '../../lib/seed'

export const metadata = { POST: { requireAuth: true, requireFeatures: ['crm_demo.manage'] } }

export async function POST(req: Request) {
  return runCrmDemoRoute(req, 'order_create_failed', async ({ context }) => {
    await seedDemo(context.container, context.scope)
    const order = await createGeneratedOrder(context.container, context.em, context.scope)
    return NextResponse.json({ order: toSummary(order), state: await loadState(context.em.fork(), context.scope) }, { status: 201 })
  })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'CRM Demo',
  summary: 'Orders',
  methods: {
    POST: { summary: 'Simulate a new complete quote request e-mail (New order)', responses: [{ status: 200, description: 'OK' }], errors: [{ status: 401, description: 'Unauthorized', schema: crmDemoErrorSchema }] },
  },
}
