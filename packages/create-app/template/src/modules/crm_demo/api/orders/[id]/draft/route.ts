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
import { saveDraft, toDetail } from '../../../../lib/orders'

export const metadata = { PUT: { requireAuth: true, requireFeatures: ['crm_demo.manage'] } }

export async function PUT(req: Request, ctx: RouteContext) {
  return runCrmDemoRoute(req, 'draft_save_failed', async ({ context, translate }) => {
    const id = await readOrderId(ctx)
    const order = id ? await findOrder(context.em, context.scope, id) : null
    if (!order) notFound(translate)
    const input = await readJsonBody(req, draftInputSchema, translate)
    if (order.step === 'sent') return NextResponse.json({ error: translate('crm_demo.errors.alreadySent', 'This e-mail was already sent.') }, { status: 409 })
    await saveDraft(context.em, order, input)
    return NextResponse.json({ order: toDetail(order) })
  })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'CRM Demo',
  summary: 'Draft',
  methods: {
    PUT: { summary: 'Save the edited reply draft', responses: [{ status: 200, description: 'OK' }], errors: [{ status: 401, description: 'Unauthorized', schema: crmDemoErrorSchema }] },
  },
}
