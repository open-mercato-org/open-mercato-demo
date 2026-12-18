import { NextResponse } from 'next/server'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { runCrmDemoRoute, crmDemoErrorSchema, notFound } from '../../../lib/route'
import { orderIdSchema } from '../../../data/validators'
import { findOrder } from '../../../lib/orders'

type RouteContext = { params: Promise<{ id?: string }> }

async function readOrderId(ctx: RouteContext): Promise<string | null> {
  const params = await ctx.params
  const parsed = orderIdSchema.safeParse(params.id)
  return parsed.success ? parsed.data : null
}
import { toDetail } from '../../../lib/orders'

export const metadata = { GET: { requireAuth: true, requireFeatures: ['crm_demo.view'] } }

export async function GET(req: Request, ctx: RouteContext) {
  return runCrmDemoRoute(req, 'order_load_failed', async ({ context, translate }) => {
    const id = await readOrderId(ctx)
    const order = id ? await findOrder(context.em, context.scope, id) : null
    if (!order) notFound(translate)
    return NextResponse.json({ order: toDetail(order) })
  })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'CRM Demo',
  summary: 'Order detail',
  methods: {
    GET: { summary: 'Original e-mail, extraction, activity, calculation, draft and reply', responses: [{ status: 200, description: 'OK' }], errors: [{ status: 401, description: 'Unauthorized', schema: crmDemoErrorSchema }] },
  },
}
