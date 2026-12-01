import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { EntityManager } from '@mikro-orm/postgresql'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { pipelineHistoryQuerySchema } from '../../data/validators'
import { loadPipelineHistory } from '../../lib/history'
import { resolveBizdevRouteContext, toBizdevErrorResponse } from '../../lib/routeContext'
import { bizdevAgentsErrorSchema, bizdevAgentsTag, historyItemSchema } from '../openapi'

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['bizdev_agents.history.view', 'prospects.view'] },
}

export async function GET(req: Request) {
  try {
    const context = await resolveBizdevRouteContext(req)
    const url = new URL(req.url)
    const query = pipelineHistoryQuerySchema.parse(Object.fromEntries(url.searchParams.entries()))
    const scope = { tenantId: context.tenantId, organizationId: context.organizationId }
    const em = (context.ctx.container.resolve('em') as EntityManager).fork()
    const items = await loadPipelineHistory(em, scope, { companyId: query.companyId, personId: query.personId }, query.limit)
    return NextResponse.json({ items })
  } catch (err) {
    return toBizdevErrorResponse(err, 'bizdev_agents.pipeline_history.list')
  }
}

export const openApi: OpenApiRouteDoc = {
  tag: bizdevAgentsTag,
  summary: 'Pipeline history (agent vs person)',
  methods: {
    GET: {
      summary: 'Audit trail of the BizDev pipeline for a CRM person or company',
      description:
        'Reads `action_logs` for the related resources (company profile, facts, seats, prospects, drafts, touches, lead link, deal, project, pipeline starts) in date order. Each row says whether an agent principal or a person acted, and on whose behalf.',
      query: z.object({ companyId: z.string().uuid().optional(), personId: z.string().uuid().optional(), limit: z.number().optional() }),
      responses: [
        { status: 200, description: 'History rows, oldest first', schema: z.object({ items: z.array(historyItemSchema) }) },
        { status: 400, description: 'Invalid query', schema: bizdevAgentsErrorSchema },
      ],
    },
  },
}
