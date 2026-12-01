import { NextResponse } from 'next/server'
import { z } from 'zod'
import { runRouteMutationGuards } from '@open-mercato/shared/lib/crud/route-mutation-guard'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { ensureBizdevPipeline, ensureDefaultTemplate, ensureLifecycleDictionary } from '../../../lib/seeds'
import { resolveDeliveryRouteContext, toDeliveryErrorResponse } from '../../../lib/routeContext'
import { deliveryErrorSchema } from '../../openapi'

export const metadata = {
  POST: { requireAuth: true, requireFeatures: ['delivery_projects.templates.manage', 'customers.pipelines.manage'] },
}

const responseSchema = z.object({
  ok: z.literal(true),
  pipelineId: z.string().uuid(),
  leadStageId: z.string().uuid(),
  stages: z.array(z.object({ id: z.string().uuid(), label: z.string(), order: z.number() })),
  templateId: z.string().uuid(),
})

export async function POST(req: Request) {
  try {
    const context = await resolveDeliveryRouteContext(req)
    const guarded = await runRouteMutationGuards({
      container: context.ctx.container,
      req,
      auth: { userId: context.userId, tenantId: context.tenantId, organizationId: context.organizationId },
      input: { resourceKind: 'delivery_projects.settings', resourceId: null, operation: 'custom', mutationPayload: {} },
    })
    if (!guarded.ok) return guarded.response
    const scope = { tenantId: context.tenantId, organizationId: context.organizationId }
    await ensureLifecycleDictionary(context.ctx.container, scope)
    const pipeline = await ensureBizdevPipeline(context.ctx.container, scope)
    const templateId = await ensureDefaultTemplate(context.ctx.container, scope)
    await guarded.runAfterSuccess()
    return NextResponse.json({ ok: true, ...pipeline, templateId })
  } catch (err) {
    return toDeliveryErrorResponse(err, 'delivery_projects.settings.ensure_pipeline')
  }
}

export const openApi: OpenApiRouteDoc = {
  tag: 'Delivery Projects',
  summary: 'Ensure the BizDev pipeline exists',
  methods: {
    POST: {
      summary: 'Idempotently create the BizDev pipeline, its stages, the lifecycle values and the default milestone template',
      description:
        'Creates (or reuses) the "BizDev" CRM pipeline with stages "Lead (call booked)", "Qualified" and "Proposal" through the customers commands, stores its id in module config, makes sure the `opportunity` and `customer` lifecycle values exist and that a default milestone template exists.',
      responses: [
        { status: 200, description: 'Pipeline ready', schema: responseSchema },
        { status: 403, description: 'Forbidden', schema: deliveryErrorSchema },
      ],
    },
  },
}
