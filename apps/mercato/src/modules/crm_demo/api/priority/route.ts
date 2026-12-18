import { NextResponse } from 'next/server'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { runCrmDemoRoute, crmDemoErrorSchema } from '../../lib/route'
import { listOrders, priorityOrders, toSummary } from '../../lib/orders'
import { PRIORITY_DRAFT_THRESHOLD } from '../../lib/constants'

export const metadata = { GET: { requireAuth: true, requireFeatures: ['crm_demo.view'] } }

export async function GET(req: Request) {
  return runCrmDemoRoute(req, 'priority_failed', async ({ context }) => {
    const orders = await listOrders(context.em, context.scope)
    const items = priorityOrders(orders, PRIORITY_DRAFT_THRESHOLD).map(({ order, reason }) => ({ reason, order: toSummary(order) }))
    return NextResponse.json({ items, threshold: PRIORITY_DRAFT_THRESHOLD })
  })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'CRM Demo',
  summary: 'Top priority',
  methods: {
    GET: { summary: 'Unread replies, incomplete requests and large drafts that need a person', responses: [{ status: 200, description: 'OK' }], errors: [{ status: 401, description: 'Unauthorized', schema: crmDemoErrorSchema }] },
  },
}
