import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { runCrmDemoRoute, crmDemoErrorSchema, readJsonBody } from '../../lib/route'
import { loadOrCreateSettings } from '../../lib/settings'
import { isKnownIntegration, resolveIntegrationStates, type IntegrationStates } from '../../lib/integrationsCatalog'

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['crm_demo.view'] },
  PUT: { requireAuth: true, requireFeatures: ['crm_demo.manage'] },
}

const updateSchema = z.object({
  appId: z.string().min(1).max(100),
  state: z.enum(['connected', 'added']).nullable(),
})

function payload(states: IntegrationStates) {
  const connected = Object.values(states).filter((state) => state === 'connected').length
  return { states, connected, added: Object.keys(states).length }
}

export async function GET(req: Request) {
  return runCrmDemoRoute(req, 'integrations_failed', async ({ context }) => {
    const settings = await loadOrCreateSettings(context.em, context.scope)
    return NextResponse.json(payload(resolveIntegrationStates(settings.integrations)))
  })
}

export async function PUT(req: Request) {
  return runCrmDemoRoute(req, 'integrations_update_failed', async ({ req: request, context, translate }) => {
    const input = await readJsonBody(request, updateSchema, translate)
    if (!isKnownIntegration(input.appId)) {
      return NextResponse.json({ error: translate('crm_demo.errors.invalidInput', 'Invalid input.') }, { status: 400 })
    }
    const settings = await loadOrCreateSettings(context.em, context.scope)
    const states = { ...resolveIntegrationStates(settings.integrations) }
    if (input.state) states[input.appId] = input.state
    else delete states[input.appId]
    settings.integrations = states
    await context.em.flush()
    return NextResponse.json(payload(states))
  })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'CRM Demo',
  summary: 'Demo integrations catalogue state',
  methods: {
    GET: { summary: 'Added and connected demo integrations', responses: [{ status: 200, description: 'OK' }], errors: [{ status: 401, description: 'Unauthorized', schema: crmDemoErrorSchema }] },
    PUT: { summary: 'Add, connect, disconnect or remove a demo integration', responses: [{ status: 200, description: 'OK' }], errors: [{ status: 400, description: 'Invalid input', schema: crmDemoErrorSchema }, { status: 401, description: 'Unauthorized', schema: crmDemoErrorSchema }] },
  },
}
