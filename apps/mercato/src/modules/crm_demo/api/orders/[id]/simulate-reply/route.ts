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
import { simulateReply, toDetail } from '../../../../lib/orders'
import { notifyQuoteReply } from '../../../../lib/notify'

export const metadata = { POST: { requireAuth: true, requireFeatures: ['crm_demo.manage'] } }

export async function POST(req: Request, ctx: RouteContext) {
  return runCrmDemoRoute(req, 'simulate_reply_failed', async ({ context, translate }) => {
    const id = await readOrderId(ctx)
    const order = id ? await findOrder(context.em, context.scope, id) : null
    if (!order) notFound(translate)
    if (order.step !== 'sent') {
      return NextResponse.json({ error: translate('crm_demo.errors.notSent', 'Only a sent quote can receive a reply.') }, { status: 409 })
    }
    await simulateReply(context.em, order)
    await notifyQuoteReply(context.container, context.scope, order).catch(() => undefined)
    return NextResponse.json({ order: toDetail(order) })
  })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'CRM Demo',
  summary: 'Simulate the customer replying to the sent quote',
  methods: {
    POST: { summary: 'Simulate the customer replying to the sent quote', responses: [{ status: 200, description: 'OK' }], errors: [{ status: 401, description: 'Unauthorized', schema: crmDemoErrorSchema }] },
  },
}
