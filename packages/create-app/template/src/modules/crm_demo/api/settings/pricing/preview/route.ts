import { NextResponse } from 'next/server'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { crmDemoErrorSchema, readJsonBody, runCrmDemoRoute } from '../../../../lib/route'
import { getPricingRules, loadOrCreateSettings } from '../../../../lib/settings'
import { ANNA_REQUEST, calculateQuote, validatePricingRules, type QuoteInput } from '../../../../lib/pricing/calculate'
import {
  normalizePricingRulesInput,
  pricingPreviewResponseSchema,
  pricingPreviewSchema,
} from '../../../../lib/pricing/validators'

export const metadata = {
  POST: { requireAuth: true, requireFeatures: ['crm_demo.view'] },
}

export async function POST(req: Request) {
  return runCrmDemoRoute(req, 'pricing.preview', async ({ req: request, context, translate }) => {
    const body = await readJsonBody(request, pricingPreviewSchema, translate)
    const settings = await loadOrCreateSettings(context.em, context.scope)
    const savedRules = getPricingRules(settings)
    const rules = body.rules ? normalizePricingRulesInput(body.rules, savedRules) : savedRules
    const input: QuoteInput = {
      panel: body.input?.panel ?? ANNA_REQUEST.panel,
      areaM2: body.input?.areaM2 ?? ANNA_REQUEST.areaM2,
      pitchDeg: body.input?.pitchDeg ?? ANNA_REQUEST.pitchDeg,
      ridgeM: body.input?.ridgeM ?? ANNA_REQUEST.ridgeM,
      city: body.input?.city ?? ANNA_REQUEST.city,
    }
    const error = validatePricingRules(rules, input)
    return NextResponse.json({
      calculation: calculateQuote(input, error ? savedRules : rules, settings.rulesVersion),
      saved: calculateQuote(input, savedRules, settings.rulesVersion),
      error,
    })
  })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'CRM demo',
  summary: 'Pricing engine preview',
  methods: {
    POST: {
      summary: 'Preview a quote with unsaved rules',
      description: 'Calculates the example quote (Alder Construction, 240 m², 35°, 12 m ridge) for the given rules and the saved rules. The panel and dimensions can be overridden.',
      requestBody: { contentType: 'application/json', schema: pricingPreviewSchema },
      responses: [{ status: 200, description: 'Preview calculation', schema: pricingPreviewResponseSchema }],
      errors: [
        { status: 400, description: 'Invalid input', schema: crmDemoErrorSchema },
        { status: 401, description: 'Unauthorized', schema: crmDemoErrorSchema },
        { status: 500, description: 'Unexpected failure', schema: crmDemoErrorSchema },
      ],
    },
  },
}
