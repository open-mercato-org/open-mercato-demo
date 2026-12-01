import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { EntityManager } from '@mikro-orm/postgresql'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { pipelineRunsQuerySchema } from '../../data/validators'
import { listPipelineRuns, serializePipelineRun } from '../../lib/projection'
import { loadProspects } from '../../lib/peers'
import { resolveBizdevRouteContext, toBizdevErrorResponse } from '../../lib/routeContext'
import { bizdevAgentsErrorSchema, bizdevAgentsTag, pipelineRunSchema } from '../openapi'

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['bizdev_agents.history.view'] },
}

const UUID = z.string().uuid()

export async function GET(req: Request) {
  try {
    const context = await resolveBizdevRouteContext(req)
    const url = new URL(req.url)
    const query = pipelineRunsQuerySchema.parse(Object.fromEntries(url.searchParams.entries()))
    const scope = { tenantId: context.tenantId, organizationId: context.organizationId }
    const em = (context.ctx.container.resolve('em') as EntityManager).fork()
    const prospectIds = (query.prospectIds ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter((value) => UUID.safeParse(value).success)
      .slice(0, 100)
    if (query.personId) {
      const prospects = await loadProspects(em, scope, { customerPersonId: query.personId })
      prospectIds.push(...prospects.map((prospect) => prospect.id))
    }
    const rows = await listPipelineRuns(em, scope, {
      companyIds: query.companyId ? [query.companyId] : [],
      personIds: query.personId ? [query.personId] : [],
      prospectIds,
      strategyIds: query.strategyId ? [query.strategyId] : [],
    })
    return NextResponse.json({ items: rows.map(serializePipelineRun) })
  } catch (err) {
    return toBizdevErrorResponse(err, 'bizdev_agents.pipeline_runs.list')
  }
}

export const openApi: OpenApiRouteDoc = {
  tag: bizdevAgentsTag,
  summary: 'Pipeline projection',
  methods: {
    GET: {
      summary: 'Pipeline status for companies, people, prospects or a strategy',
      description:
        'Reads the `bizdev_pipeline_runs` projection: the last process and step per company, prospect or strategy, the agent run, the hook-match reason and any error.',
      query: pipelineRunsQuerySchema,
      responses: [
        { status: 200, description: 'Projection rows', schema: z.object({ items: z.array(pipelineRunSchema) }) },
        { status: 400, description: 'Invalid query', schema: bizdevAgentsErrorSchema },
      ],
    },
  },
}
