import { NextResponse } from 'next/server'
import type { EntityManager } from '@mikro-orm/postgresql'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { PIPELINE_RESOURCE_KIND } from '../../../../data/constants'
import type { PipelineStartResult } from '../../../../commands/pipeline'
import { findPipelineRun, isActiveStatus } from '../../../../lib/projection'
import { hasActiveDraft, resolvePeers } from '../../../../lib/peers'
import { readRouteId, resolveBizdevRouteContext, runGuardedCommand, toBizdevErrorResponse } from '../../../../lib/routeContext'
import { bizdevAgentsErrorSchema, bizdevAgentsTag, processStartedSchema } from '../../../openapi'

export const metadata = {
  POST: { requireAuth: true, requireFeatures: ['bizdev_agents.run', 'prospects.view'] },
}

type RouteParams = { params: Promise<{ id?: string }> | { id?: string } }

export async function POST(req: Request, routeCtx: RouteParams) {
  try {
    const context = await resolveBizdevRouteContext(req)
    const prospectId = await readRouteId(routeCtx?.params)
    if (!prospectId) throw new CrudHttpError(404, { error: context.translate('bizdev_agents.errors.prospectNotFound', 'Prospect not found') })
    const scope = { tenantId: context.tenantId, organizationId: context.organizationId }
    const prospect = await resolvePeers(context.ctx.container).prospects.getProspect(prospectId, scope)
    if (!prospect) throw new CrudHttpError(404, { error: context.translate('bizdev_agents.errors.prospectNotFound', 'Prospect not found') })
    const em = (context.ctx.container.resolve('em') as EntityManager).fork()
    if (await hasActiveDraft(em, scope, prospectId)) {
      throw new CrudHttpError(409, {
        error: context.translate('bizdev_agents.errors.activeDraftExists', 'The prospect already has a draft waiting'),
        code: 'active_draft_exists',
      })
    }
    const current = await findPipelineRun(em, scope, { kind: 'prospect', id: prospectId })
    if (current && current.lastProcess === 'draft' && isActiveStatus(current.status)) {
      throw new CrudHttpError(409, {
        error: context.translate('bizdev_agents.errors.alreadyRunning', 'This process is already running'),
        code: 'already_running',
      })
    }
    const outcome = await runGuardedCommand<PipelineStartResult>(req, context, {
      commandId: 'bizdev_agents.pipeline.start',
      resourceKind: PIPELINE_RESOURCE_KIND,
      resourceId: prospectId,
      input: {
        tenantId: context.tenantId,
        organizationId: context.organizationId,
        process: 'draft',
        subjectId: prospectId,
        prospectId,
        companyId: prospect.customerCompanyId,
        strategyId: prospect.strategyId,
        reason: 'manual',
      },
    })
    if (!outcome.ok) return outcome.response
    return NextResponse.json({ ok: true, ...outcome.result }, { status: 202 })
  } catch (err) {
    return toBizdevErrorResponse(err, 'bizdev_agents.draft.start')
  }
}

export const openApi: OpenApiRouteDoc = {
  tag: bizdevAgentsTag,
  summary: 'Retry the hook match and draft for a prospect',
  methods: {
    POST: {
      summary: 'Start the bizdev.draft process',
      description:
        'Runs the deterministic hook matcher and, when a Live hook fits, the message drafter with the outreach guards and one repair attempt. The draft lands in outreach as `pending_approval`. Refused while a draft is pending or approved.',
      responses: [
        { status: 202, description: 'Process started', schema: processStartedSchema },
        { status: 404, description: 'Prospect not found', schema: bizdevAgentsErrorSchema },
        { status: 409, description: '`active_draft_exists` or `already_running`', schema: bizdevAgentsErrorSchema },
      ],
    },
  },
}
