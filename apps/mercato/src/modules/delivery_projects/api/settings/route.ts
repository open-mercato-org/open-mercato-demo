import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { loadPipelineConfig } from '../../lib/pipelineConfig'
import { resolveDeliveryRouteContext, toDeliveryErrorResponse } from '../../lib/routeContext'
import { deliveryErrorSchema } from '../openapi'

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['delivery_projects.view'] },
}

const responseSchema = z.object({
  pipeline: z.object({ pipelineId: z.string().uuid(), leadStageId: z.string().uuid() }).nullable(),
})

export async function GET(req: Request) {
  try {
    const context = await resolveDeliveryRouteContext(req)
    const pipeline = await loadPipelineConfig(context.ctx.container, {
      tenantId: context.tenantId,
      organizationId: context.organizationId,
    })
    return NextResponse.json({ pipeline })
  } catch (err) {
    return toDeliveryErrorResponse(err, 'delivery_projects.settings.read')
  }
}

export const openApi: OpenApiRouteDoc = {
  tag: 'Delivery Projects',
  summary: 'Read delivery project settings',
  methods: {
    GET: {
      summary: 'Return the configured BizDev pipeline for the current organization',
      description: 'The BizDev pipeline id and its lead stage id are stored in module config when the pipeline is seeded.',
      responses: [
        { status: 200, description: 'Settings', schema: responseSchema },
        { status: 401, description: 'Unauthorized', schema: deliveryErrorSchema },
      ],
    },
  },
}
