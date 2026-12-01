import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { EntityManager } from '@mikro-orm/postgresql'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { readJsonSafe } from '@open-mercato/shared/lib/http/readJsonSafe'
import { PIPELINE_RESOURCE_KIND } from '../../../../data/constants'
import type { PipelineStartResult } from '../../../../commands/pipeline'
import { findPipelineRun, isActiveStatus } from '../../../../lib/projection'
import { loadCompanyProfiles } from '../../../../lib/peers'
import { readRouteId, resolveBizdevRouteContext, runGuardedCommand, toBizdevErrorResponse } from '../../../../lib/routeContext'
import { bizdevAgentsErrorSchema, bizdevAgentsTag, processStartedSchema } from '../../../openapi'

export const metadata = {
  POST: { requireAuth: true, requireFeatures: ['bizdev_agents.run', 'prospects.view'] },
}

const bodySchema = z.object({ strategyId: z.string().uuid().optional() }).strict()

type RouteParams = { params: Promise<{ id?: string }> | { id?: string } }

export async function POST(req: Request, routeCtx: RouteParams) {
  try {
    const context = await resolveBizdevRouteContext(req)
    const companyId = await readRouteId(routeCtx?.params)
    if (!companyId) throw new CrudHttpError(404, { error: context.translate('bizdev_agents.errors.companyNotFound', 'Company not found') })
    const body = bodySchema.parse((await readJsonSafe<Record<string, unknown>>(req, {})) ?? {})
    const scope = { tenantId: context.tenantId, organizationId: context.organizationId }
    const em = (context.ctx.container.resolve('em') as EntityManager).fork()
    const profiles = await loadCompanyProfiles(em, scope, { customerCompanyId: companyId })
    const profile = body.strategyId ? profiles.find((entry) => entry.strategyId === body.strategyId) : profiles[0]
    if (!profile) {
      throw new CrudHttpError(404, {
        error: context.translate('bizdev_agents.errors.companyNotInStrategy', 'The company is not in a strategy yet'),
        code: 'company_not_in_strategy',
      })
    }
    const current = await findPipelineRun(em, scope, { kind: 'company', id: companyId })
    if (current && current.lastProcess === 'research' && isActiveStatus(current.status)) {
      throw new CrudHttpError(409, {
        error: context.translate('bizdev_agents.errors.alreadyRunning', 'This process is already running'),
        code: 'already_running',
      })
    }
    const outcome = await runGuardedCommand<PipelineStartResult>(req, context, {
      commandId: 'bizdev_agents.pipeline.start',
      resourceKind: PIPELINE_RESOURCE_KIND,
      resourceId: companyId,
      input: {
        tenantId: context.tenantId,
        organizationId: context.organizationId,
        process: 'research',
        subjectId: companyId,
        companyId,
        strategyId: profile.strategyId,
        reason: 'manual',
      },
    })
    if (!outcome.ok) return outcome.response
    return NextResponse.json({ ok: true, ...outcome.result }, { status: 202 })
  } catch (err) {
    return toBizdevErrorResponse(err, 'bizdev_agents.research.start')
  }
}

export const openApi: OpenApiRouteDoc = {
  tag: bizdevAgentsTag,
  summary: 'Re-research a company',
  methods: {
    POST: {
      summary: 'Start the bizdev.research process',
      description:
        'Starts the company researcher for a CRM company that is in a strategy (the given `strategyId`, or the most recent one). Facts and seats are recorded through `prospects.fact.record` / `prospects.seat.set` as the agent principal on behalf of the caller.',
      requestBody: { schema: bodySchema },
      responses: [
        { status: 202, description: 'Process started', schema: processStartedSchema },
        { status: 404, description: '`company_not_in_strategy`', schema: bizdevAgentsErrorSchema },
        { status: 409, description: '`already_running`', schema: bizdevAgentsErrorSchema },
      ],
    },
  },
}
