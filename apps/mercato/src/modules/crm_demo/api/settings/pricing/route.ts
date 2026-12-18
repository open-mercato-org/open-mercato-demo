import { NextResponse } from 'next/server'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { crmDemoErrorSchema, readJsonBody, runCrmDemoRoute } from '../../../lib/route'
import { getPricingRules, loadOrCreateSettings } from '../../../lib/settings'
import { validatePricingRules } from '../../../lib/pricing/calculate'
import { PRICING_SECTIONS, defaultPricingRules } from '../../../lib/pricing/definitions'
import {
  normalizePricingRulesInput,
  pricingSaveSchema,
  pricingSettingsResponseSchema,
} from '../../../lib/pricing/validators'
import type { CrmDemoSettings } from '../../../data/entities'

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['crm_demo.view'] },
  PUT: { requireAuth: true, requireFeatures: ['crm_demo.manage'] },
}

function pricingPayload(settings: CrmDemoSettings) {
  return {
    rules: getPricingRules(settings),
    rulesVersion: settings.rulesVersion,
    sections: PRICING_SECTIONS,
    defaults: defaultPricingRules(),
    highlightRule: settings.highlightRule ?? null,
  }
}

export async function GET(req: Request) {
  return runCrmDemoRoute(req, 'pricing.get', async ({ context }) => {
    const settings = await loadOrCreateSettings(context.em, context.scope)
    return NextResponse.json(pricingPayload(settings))
  })
}

export async function PUT(req: Request) {
  return runCrmDemoRoute(req, 'pricing.save', async ({ req: request, context, translate }) => {
    const body = await readJsonBody(request, pricingSaveSchema, translate)
    const settings = await loadOrCreateSettings(context.em, context.scope)
    const rules = normalizePricingRulesInput(body.rules, getPricingRules(settings))
    const issue = validatePricingRules(rules)
    if (issue) throw new CrudHttpError(400, { error: issue })
    settings.pricingRules = rules
    settings.rulesVersion = (settings.rulesVersion ?? 1) + 1
    settings.highlightRule = null
    settings.updatedAt = new Date()
    await context.em.flush()
    return NextResponse.json(pricingPayload(settings))
  })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'CRM demo',
  summary: 'Pricing engine rules',
  methods: {
    GET: {
      summary: 'Get pricing rules',
      description: 'Returns the saved pricing rules (merged with defaults), the rules version, parameter sections, defaults and the rule highlighted by Ask AI.',
      responses: [{ status: 200, description: 'Pricing rules', schema: pricingSettingsResponseSchema }],
      errors: [
        { status: 401, description: 'Unauthorized', schema: crmDemoErrorSchema },
        { status: 500, description: 'Unexpected failure', schema: crmDemoErrorSchema },
      ],
    },
    PUT: {
      summary: 'Save pricing rules',
      description: 'Validates and saves the pricing rules, increments the rules version and clears the Ask AI highlight.',
      requestBody: { contentType: 'application/json', schema: pricingSaveSchema },
      responses: [{ status: 200, description: 'Saved pricing rules', schema: pricingSettingsResponseSchema }],
      errors: [
        { status: 400, description: 'Invalid rules', schema: crmDemoErrorSchema },
        { status: 401, description: 'Unauthorized', schema: crmDemoErrorSchema },
        { status: 500, description: 'Unexpected failure', schema: crmDemoErrorSchema },
      ],
    },
  },
}
