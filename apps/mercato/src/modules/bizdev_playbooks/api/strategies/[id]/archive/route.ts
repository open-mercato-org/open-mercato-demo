import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { readJsonSafe } from '@open-mercato/shared/lib/http/readJsonSafe'
import type { BizdevStrategy } from '../../../../data/entities'
import { STRATEGY_RESOURCE_KIND } from '../../../../commands/shared'
import { serializeStrategy } from '../../../../lib/serialization'
import { executePlaybookCommand, playbookRouteErrorResponse } from '../../../../lib/routeContext'
import { bizdevPlaybooksTag, playbookErrorSchema } from '../../../openapi'

export const metadata = {
  POST: { requireAuth: true, requireFeatures: ['bizdev_playbooks.strategies.manage'] },
}

type RouteContext = { params: Promise<{ id?: string }> }

const paramsSchema = z.object({ id: z.string().uuid() })
const bodySchema = z.object({ archived: z.boolean().default(true) })

export async function POST(req: Request, routeCtx: RouteContext) {
  try {
    const { id } = paramsSchema.parse(await routeCtx.params)
    const body = bodySchema.parse((await readJsonSafe<Record<string, unknown>>(req, {})) ?? {})
    const outcome = await executePlaybookCommand<BizdevStrategy>(req, {
      commandId: 'bizdev_playbooks.strategy.archive',
      input: { id, archived: body.archived },
      resourceKind: STRATEGY_RESOURCE_KIND,
      resourceId: id,
    })
    if (!outcome.ok) return outcome.response
    return NextResponse.json({ ok: true, strategy: serializeStrategy(outcome.result) })
  } catch (err) {
    return playbookRouteErrorResponse(err, 'strategy.archive')
  }
}

export const openApi: OpenApiRouteDoc = {
  tag: bizdevPlaybooksTag,
  summary: 'Archive or restore a strategy',
  methods: {
    POST: {
      summary: 'Archive (default) or restore a strategy',
      description: 'Sets the strategy status to `archived` or back to `active`. Send the optimistic-lock header with the strategy `updatedAt`.',
      requestBody: { contentType: 'application/json', schema: bodySchema },
      responses: [
        { status: 200, description: 'Strategy updated', schema: z.object({ ok: z.literal(true), strategy: z.object({ id: z.string().uuid() }).passthrough() }) },
        { status: 404, description: 'Strategy not found', schema: playbookErrorSchema },
      ],
    },
  },
}
