import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { runCrmDemoRoute, crmDemoErrorSchema, notFound, readJsonBody } from '../../../lib/route'
import { findOrder, simulateReply, toDetail } from '../../../lib/orders'
import { notifyQuoteReply } from '../../../lib/notify'
import { loadOrCreateSettings } from '../../../lib/settings'
import { TEAMS_APP_ID, isIntegrationConnected } from '../../../lib/integrationsCatalog'
import type { TeamsPreview } from '../../../lib/workflowsView'

export const metadata = { POST: { requireAuth: true, requireFeatures: ['crm_demo.manage'] } }

const simulateReplySchema = z.object({ orderId: z.string().uuid() })

export async function POST(req: Request) {
  return runCrmDemoRoute(req, 'workflow_simulate_reply_failed', async ({ req: request, context, translate }) => {
    const { orderId } = await readJsonBody(request, simulateReplySchema, translate)
    const order = await findOrder(context.em, context.scope, orderId)
    if (!order) notFound(translate)
    if (order.step !== 'sent') {
      return NextResponse.json({ error: translate('crm_demo.errors.notSent', 'Only a sent quote can receive a reply.') }, { status: 409 })
    }
    await simulateReply(context.em, order)
    await notifyQuoteReply(context.container, context.scope, order).catch(() => undefined)
    const settings = await loadOrCreateSettings(context.em, context.scope)
    const connected = isIntegrationConnected(settings.integrations, TEAMS_APP_ID)
    const quoteNumber = order.quoteNumber ?? ''
    const message: TeamsPreview | null = connected
      ? {
          channel: 'Sales / Quote replies',
          title: translate('crm_demo.workflows.teams.title', '{contact} replied to {quoteNumber}', { contact: order.contactName, quoteNumber }),
          body: translate('crm_demo.workflows.teams.body', '{company} is asking about delivery and unloading.', { company: order.companyName }),
          company: order.companyName,
          quoteNumber,
        }
      : null
    return NextResponse.json({ order: toDetail(order), teams: { connected, message } })
  })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'CRM Demo',
  summary: 'Simulate a customer reply from the Quote monitoring workflow',
  methods: {
    POST: {
      summary: 'Store a customer reply, raise the notification and return the Teams preview',
      responses: [{ status: 200, description: 'OK' }],
      errors: [
        { status: 401, description: 'Unauthorized', schema: crmDemoErrorSchema },
        { status: 404, description: 'Not found', schema: crmDemoErrorSchema },
        { status: 409, description: 'Quote not sent', schema: crmDemoErrorSchema },
      ],
    },
  },
}
