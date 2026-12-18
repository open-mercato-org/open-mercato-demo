import { NextResponse } from 'next/server'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { crmDemoErrorSchema, readJsonBody, runCrmDemoRoute } from '../../../../lib/route'
import { getPricingRules, loadOrCreateSettings } from '../../../../lib/settings'
import { ANNA_REQUEST, calculateQuote } from '../../../../lib/pricing/calculate'
import { parsePricingCsv } from '../../../../lib/pricing/csv'
import {
  normalizePricingRulesInput,
  pricingImportResponseSchema,
  pricingImportSchema,
} from '../../../../lib/pricing/validators'

export const metadata = {
  POST: { requireAuth: true, requireFeatures: ['crm_demo.manage'] },
}

export async function POST(req: Request) {
  return runCrmDemoRoute(req, 'pricing.import', async ({ req: request, context, translate }) => {
    const body = await readJsonBody(request, pricingImportSchema, translate)
    const settings = await loadOrCreateSettings(context.em, context.scope)
    const savedRules = getPricingRules(settings)
    const base = body.base ? normalizePricingRulesInput(body.base, savedRules) : savedRules
    const result = parsePricingCsv(body.csv, base)
    return NextResponse.json({
      ...result,
      before: result.rules ? calculateQuote(ANNA_REQUEST, base, settings.rulesVersion) : null,
      after: result.rules ? calculateQuote(ANNA_REQUEST, result.rules, settings.rulesVersion) : null,
    })
  })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'CRM demo',
  summary: 'Pricing engine CSV import',
  methods: {
    POST: {
      summary: 'Parse a pricing CSV',
      description: 'Parses a full rules export (`key,parameter,value,unit,options`) or a short price list (`code,standard_eur,volume_eur`) on top of the given base rules. Nothing is saved.',
      requestBody: { contentType: 'application/json', schema: pricingImportSchema },
      responses: [{ status: 200, description: 'Parse result', schema: pricingImportResponseSchema }],
      errors: [
        { status: 400, description: 'Invalid input', schema: crmDemoErrorSchema },
        { status: 401, description: 'Unauthorized', schema: crmDemoErrorSchema },
        { status: 500, description: 'Unexpected failure', schema: crmDemoErrorSchema },
      ],
    },
  },
}
