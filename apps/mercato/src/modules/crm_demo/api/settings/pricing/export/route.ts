import { z } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { crmDemoErrorSchema, runCrmDemoRoute } from '../../../../lib/route'
import { getPricingRules, loadOrCreateSettings } from '../../../../lib/settings'
import { exportRulesCsv } from '../../../../lib/pricing/csv'

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['crm_demo.view'] },
}

export async function GET(req: Request) {
  return runCrmDemoRoute(req, 'pricing.export', async ({ context }) => {
    const settings = await loadOrCreateSettings(context.em, context.scope)
    const csv = exportRulesCsv(getPricingRules(settings))
    return new Response(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="roofing-pricing-rules.csv"',
        'Cache-Control': 'no-store',
      },
    })
  })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'CRM demo',
  summary: 'Pricing engine CSV export',
  methods: {
    GET: {
      summary: 'Export saved pricing rules',
      description: 'Downloads the saved pricing rules as a 145-row CSV with the header `key,parameter,value,unit,options`.',
      responses: [{ status: 200, description: 'CSV file', mediaType: 'text/csv', schema: z.string() }],
      errors: [
        { status: 401, description: 'Unauthorized', schema: crmDemoErrorSchema },
        { status: 500, description: 'Unexpected failure', schema: crmDemoErrorSchema },
      ],
    },
  },
}
