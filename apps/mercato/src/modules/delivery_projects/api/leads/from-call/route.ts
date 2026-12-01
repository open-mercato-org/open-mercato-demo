import { NextResponse } from 'next/server'
import { z } from 'zod'
import { readJsonSafe } from '@open-mercato/shared/lib/http/readJsonSafe'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { LEAD_LINK_RESOURCE_KIND } from '../../../data/constants'
import { leadFromCallSchema, type LeadFromCallInput } from '../../../data/validators'
import type { LeadConversionResult } from '../../../lib/leadConversion'
import { runGuardedCommand } from '../../../lib/guardedCommandRoute'
import { resolveDeliveryRouteContext, toDeliveryErrorResponse } from '../../../lib/routeContext'
import { deliveryErrorSchema } from '../../openapi'

export const metadata = {
  POST: { requireAuth: true, requireFeatures: ['delivery_projects.manage'] },
}

const bodySchema = leadFromCallSchema.omit({ tenantId: true, organizationId: true })

const responseSchema = z.object({
  ok: z.literal(true),
  outcome: z.enum(['already_linked', 'linked_existing_deal', 'created_deal']),
  dealId: z.string().uuid(),
  leadLinkId: z.string().uuid(),
  lifecycleUpdated: z.boolean(),
})

function toRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

export async function POST(req: Request) {
  try {
    const context = await resolveDeliveryRouteContext(req)
    const body = bodySchema.parse(toRecord(await readJsonSafe(req, {})))
    const scoped = { tenantId: context.tenantId, organizationId: context.organizationId }
    const input: LeadFromCallInput = { ...body, ...scoped }
    const outcome = await runGuardedCommand<LeadFromCallInput, LeadConversionResult>(req, context, {
      commandId: 'delivery_projects.lead.create_from_call',
      resourceKind: LEAD_LINK_RESOURCE_KIND,
      resourceId: null,
      operation: 'create',
      input,
      reparse: (payload) => leadFromCallSchema.parse({ ...payload, ...scoped }),
    })
    if (!outcome.ok) return outcome.response
    const result = outcome.result
    return NextResponse.json({
      ok: true,
      outcome: result.outcome,
      dealId: result.dealId,
      leadLinkId: result.leadLinkId,
      lifecycleUpdated: result.lifecycleUpdated,
    }, { status: result.outcome === 'already_linked' ? 200 : 201 })
  } catch (err) {
    return toDeliveryErrorResponse(err, 'delivery_projects.lead.create_from_call')
  }
}

export const openApi: OpenApiRouteDoc = {
  tag: 'Delivery Projects',
  summary: 'Convert a booked call into a CRM lead',
  methods: {
    POST: {
      summary: 'Create (or link) the BizDev lead deal for a booked call',
      description:
        'Runs the same idempotent command as the `outreach.call.booked` subscriber: links an existing open BizDev deal for the person or creates a new deal at stage "Lead (call booked)", stores the lead link and promotes the company lifecycle stage to `opportunity` unless it is already `customer`. Used for manual "Convert to lead".',
      requestBody: { contentType: 'application/json', schema: bodySchema },
      responses: [
        { status: 201, description: 'Lead created or existing deal linked', schema: responseSchema },
        { status: 200, description: 'The call was already converted', schema: responseSchema },
        { status: 400, description: 'Invalid input', schema: deliveryErrorSchema },
      ],
    },
  },
}
