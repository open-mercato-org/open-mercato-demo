import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { CrudHttpError, notFound } from '@open-mercato/shared/lib/crud/errors'
import { readJsonSafe } from '@open-mercato/shared/lib/http/readJsonSafe'
import { hookMatchRequestSchema, type MatchContext } from '../../../data/validators'
import { BIZDEV_HOOK_MATCHER, type BizdevHookMatcher } from '../../../lib/playbookService'
import { resolveProspectMatchContext } from '../../../lib/prospectContext'
import { loadStrategy } from '../../../lib/repository'
import { playbookRouteErrorResponse, resolvePlaybookRouteContext } from '../../../lib/routeContext'
import type { EntityManager } from '@mikro-orm/postgresql'
import { bizdevPlaybooksTag, playbookErrorSchema } from '../../openapi'

export const metadata = {
  POST: { requireAuth: true, requireFeatures: ['bizdev_playbooks.hooks.view'] },
}

const leafTraceSchema = z.object({
  field: z.string(),
  operator: z.string(),
  expected: z.unknown(),
  actual: z.unknown(),
  passed: z.boolean(),
})

const rejectionSchema = z.object({
  hookId: z.string().uuid(),
  title: z.string(),
  failedOn: z.enum(['use_when', 'dont_use_when', 'channel']),
  trace: z.array(leafTraceSchema),
})

const matchResponseSchema = z.object({
  hook: z.object({ id: z.string().uuid(), title: z.string() }).nullable(),
  reason: z.object({ useWhen: z.array(leafTraceSchema), dontUseWhen: z.array(leafTraceSchema) }),
  rejected: z.array(rejectionSchema),
  closestRejection: rejectionSchema.nullable(),
  strategyId: z.string().uuid().nullable(),
  source: z.enum(['prospect', 'inline']),
})

export async function POST(req: Request) {
  try {
    const body = hookMatchRequestSchema.parse((await readJsonSafe<Record<string, unknown>>(req, {})) ?? {})
    const { ctx, scope } = await resolvePlaybookRouteContext(req)
    let strategyId: string | null = body.strategyId ?? null
    let baseContext = body.context ?? null
    let source: 'prospect' | 'inline' = 'inline'
    if (!baseContext && body.prospectId) {
      const outcome = await resolveProspectMatchContext(ctx.container, body.prospectId, scope)
      if (outcome.status === 'unavailable') {
        throw new CrudHttpError(501, { error: 'bizdev_playbooks.errors.prospectsUnavailable', code: 'prospects_unavailable' })
      }
      if (outcome.status === 'not_found') {
        throw notFound('bizdev_playbooks.errors.prospectNotFound')
      }
      if (outcome.status === 'invalid') {
        throw new CrudHttpError(422, { error: 'bizdev_playbooks.errors.prospectContextInvalid', code: 'prospect_context_invalid' })
      }
      baseContext = outcome.result.context
      strategyId = body.strategyId ?? outcome.result.strategyId
      source = 'prospect'
    }
    if (!baseContext) {
      throw new CrudHttpError(422, { error: 'bizdev_playbooks.errors.matchSubjectRequired', code: 'match_subject_required' })
    }
    if (strategyId) {
      const strategy = await loadStrategy((ctx.container.resolve('em') as EntityManager).fork(), scope, strategyId)
      if (!strategy) throw notFound('bizdev_playbooks.errors.strategyNotFound')
    }
    const context: MatchContext = { ...baseContext, channel: body.channel }
    const matcher = ctx.container.resolve(BIZDEV_HOOK_MATCHER) as BizdevHookMatcher
    const match = await matcher.match({ scope, strategyId, context })
    return NextResponse.json({ ...match, strategyId, source })
  } catch (err) {
    return playbookRouteErrorResponse(err, 'hook.match')
  }
}

export const openApi: OpenApiRouteDoc = {
  tag: bizdevPlaybooksTag,
  summary: 'Match a hook',
  methods: {
    POST: {
      summary: 'Dry-run the hook matcher',
      description:
        'Evaluates Live hooks (strategy-scoped and global) for a channel and returns the winning hook with a leaf-by-leaf reason trace. Pass `prospectId` (context from the `prospects` module, 501 when that module is not installed) or an inline `context`. Persists nothing.',
      requestBody: { contentType: 'application/json', schema: hookMatchRequestSchema },
      responses: [
        { status: 200, description: 'Match result (hook is null when nothing fits)', schema: matchResponseSchema },
        { status: 404, description: 'Prospect or strategy not found', schema: playbookErrorSchema },
        { status: 501, description: 'The prospects module is not installed (`prospects_unavailable`)', schema: playbookErrorSchema },
      ],
    },
  },
}
