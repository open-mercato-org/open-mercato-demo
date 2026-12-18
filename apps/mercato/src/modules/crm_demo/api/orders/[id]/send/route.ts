import { NextResponse } from 'next/server'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { runCrmDemoRoute, crmDemoErrorSchema, notFound, readJsonBody } from '../../../../lib/route'
import { orderIdSchema } from '../../../../data/validators'
import { findOrder } from '../../../../lib/orders'

type RouteContext = { params: Promise<{ id?: string }> }

async function readOrderId(ctx: RouteContext): Promise<string | null> {
  const params = await ctx.params
  const parsed = orderIdSchema.safeParse(params.id)
  return parsed.success ? parsed.data : null
}
import { draftInputSchema } from '../../../../data/validators'
import { sendDraft, toDetail } from '../../../../lib/orders'

export const metadata = { POST: { requireAuth: true, requireFeatures: ['crm_demo.manage'] } }

export async function POST(req: Request, ctx: RouteContext) {
  return runCrmDemoRoute(req, 'send_failed', async ({ context, translate }) => {
    const id = await readOrderId(ctx)
    const existing = id ? await findOrder(context.em, context.scope, id) : null
    if (!existing || !id) notFound(translate)
    const input = await readJsonBody(req, draftInputSchema, translate)
    if (existing.step !== 'draft') {
      return NextResponse.json({ error: translate('crm_demo.errors.notReady', 'Only a ready draft can be approved and sent.') }, { status: 409 })
    }
    const order = await sendDraft(context.container, context.scope, id, input)
    if (!order) notFound(translate)
    return NextResponse.json({ order: toDetail(order) })
  })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'CRM Demo',
  summary: 'Approve & send',
  methods: {
    POST: { summary: 'Approve the exact draft and send it (simulated)', responses: [{ status: 200, description: 'OK' }], errors: [{ status: 401, description: 'Unauthorized', schema: crmDemoErrorSchema }] },
  },
}
