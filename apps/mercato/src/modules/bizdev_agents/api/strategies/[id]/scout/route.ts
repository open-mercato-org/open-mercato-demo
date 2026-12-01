import { NextResponse } from 'next/server'
import type { EntityManager } from '@mikro-orm/postgresql'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { PIPELINE_RESOURCE_KIND } from '../../../../data/constants'
import type { PipelineStartResult } from '../../../../commands/pipeline'
import { findPipelineRun, isActiveStatus } from '../../../../lib/projection'
import { resolvePeers } from '../../../../lib/peers'
import { readRouteId, resolveBizdevRouteContext, runGuardedCommand, toBizdevErrorResponse } from '../../../../lib/routeContext'
import { bizdevAgentsErrorSchema, bizdevAgentsTag, processStartedSchema } from '../../../openapi'

export const metadata = {
  POST: { requireAuth: true, requireFeatures: ['bizdev_agents.run', 'bizdev_playbooks.strategies.view'] },
}

type RouteParams = { params: Promise<{ id?: string }> | { id?: string } }

export async function POST(req: Request, routeCtx: RouteParams) {
  try {
    const context = await resolveBizdevRouteContext(req)
    const strategyId = await readRouteId(routeCtx?.params)
    if (!strategyId) throw new CrudHttpError(404, { error: context.translate('bizdev_agents.errors.strategyNotFound', 'Strategy not found') })
    const scope = { tenantId: context.tenantId, organizationId: context.organizationId }
    const peers = resolvePeers(context.ctx.container)
    const [strategy, version] = await Promise.all([
      peers.playbooks.getStrategy(scope, strategyId),
      peers.playbooks.getCurrentVersion(scope, strategyId),
    ])
    if (!strategy) throw new CrudHttpError(404, { error: context.translate('bizdev_agents.errors.strategyNotFound', 'Strategy not found') })
    if (!version) {
      throw new CrudHttpError(422, {
        error: context.translate('bizdev_agents.errors.strategyNotPublished', 'Publish a strategy version before finding companies'),
        code: 'strategy_not_published',
      })
    }
    const em = (context.ctx.container.resolve('em') as EntityManager).fork()
    const current = await findPipelineRun(em, scope, { kind: 'strategy', id: strategyId })
    if (current && current.lastProcess === 'scout' && isActiveStatus(current.status)) {
      throw new CrudHttpError(409, {
        error: context.translate('bizdev_agents.errors.alreadyRunning', 'This process is already running'),
        code: 'already_running',
      })
    }
    const outcome = await runGuardedCommand<PipelineStartResult>(req, context, {
      commandId: 'bizdev_agents.pipeline.start',
      resourceKind: PIPELINE_RESOURCE_KIND,
      resourceId: strategyId,
      input: {
        tenantId: context.tenantId,
        organizationId: context.organizationId,
        process: 'scout',
        subjectId: strategyId,
        strategyId,
        reason: 'manual',
      },
    })
    if (!outcome.ok) return outcome.response
    return NextResponse.json({ ok: true, ...outcome.result }, { status: 202 })
  } catch (err) {
    return toBizdevErrorResponse(err, 'bizdev_agents.scout.start')
  }
}

export const openApi: OpenApiRouteDoc = {
  tag: bizdevAgentsTag,
  summary: 'Find companies for a strategy',
  methods: {
    POST: {
      summary: 'Start the bizdev.scout process',
      description:
        'Starts the company scout on the live web for the strategy\'s published version. Every candidate is added through `prospects.company.add` as the agent principal on behalf of the caller. Asynchronous: returns the Agent Orchestrator execution id.',
      responses: [
        { status: 202, description: 'Process started', schema: processStartedSchema },
        { status: 404, description: 'Strategy not found', schema: bizdevAgentsErrorSchema },
        { status: 409, description: '`already_running`', schema: bizdevAgentsErrorSchema },
        { status: 422, description: '`strategy_not_published`', schema: bizdevAgentsErrorSchema },
      ],
    },
  },
}
