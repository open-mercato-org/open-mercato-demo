import { NextResponse } from 'next/server'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { runCrmDemoRoute, crmDemoErrorSchema, notFound } from '../../../../lib/route'
import { orderIdSchema } from '../../../../data/validators'
import { findOrder } from '../../../../lib/orders'

type RouteContext = { params: Promise<{ id?: string }> }

async function readOrderId(ctx: RouteContext): Promise<string | null> {
  const params = await ctx.params
  const parsed = orderIdSchema.safeParse(params.id)
  return parsed.success ? parsed.data : null
}
import { markReviewed, toDetail } from '../../../../lib/orders'

export const metadata = { POST: { requireAuth: true, requireFeatures: ['crm_demo.manage'] } }

export async function POST(req: Request, ctx: RouteContext) {
  return runCrmDemoRoute(req, 'mark_reviewed_failed', async ({ context, translate }) => {
    const id = await readOrderId(ctx)
    const order = id ? await findOrder(context.em, context.scope, id) : null
    if (!order) notFound(translate)
    await markReviewed(context.em, order)
    return NextResponse.json({ order: toDetail(order) })
  })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'CRM Demo',
  summary: 'Mark the customer reply as reviewed',
  methods: {
    POST: { summary: 'Mark the customer reply as reviewed', responses: [{ status: 200, description: 'OK' }], errors: [{ status: 401, description: 'Unauthorized', schema: crmDemoErrorSchema }] },
  },
}
