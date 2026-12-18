import { NextResponse } from 'next/server'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { runCrmDemoRoute, crmDemoErrorSchema, readJsonBody } from '../../../lib/route'
import { agentModeInputSchema } from '../../../data/validators'
import { loadState, setAgentMode } from '../../../lib/orders'

export const metadata = { PUT: { requireAuth: true, requireFeatures: ['crm_demo.manage'] } }

export async function PUT(req: Request) {
  return runCrmDemoRoute(req, 'agent_mode_failed', async ({ context, translate }) => {
    const input = await readJsonBody(req, agentModeInputSchema, translate)
    await setAgentMode(context.em, context.scope, input.mode)
    return NextResponse.json(await loadState(context.em.fork(), context.scope))
  })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'CRM Demo',
  summary: 'Agent mode',
  methods: {
    PUT: { summary: 'Switch the estimator between the scripted agent and the real LLM', responses: [{ status: 200, description: 'OK' }], errors: [{ status: 401, description: 'Unauthorized', schema: crmDemoErrorSchema }] },
  },
}
