import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import type { BizdevStrategyVersion } from '../../../../data/entities'
import { STRATEGY_RESOURCE_KIND } from '../../../../commands/shared'
import { serializeVersion } from '../../../../lib/serialization'
import { executePlaybookCommand, playbookRouteErrorResponse } from '../../../../lib/routeContext'
import { bizdevPlaybooksTag, playbookErrorSchema } from '../../../openapi'

export const metadata = {
  POST: { requireAuth: true, requireFeatures: ['bizdev_playbooks.strategies.manage'] },
}

type RouteContext = { params: Promise<{ id?: string }> }

const paramsSchema = z.object({ id: z.string().uuid() })

export async function POST(req: Request, routeCtx: RouteContext) {
  try {
    const { id } = paramsSchema.parse(await routeCtx.params)
    const outcome = await executePlaybookCommand<BizdevStrategyVersion>(req, {
      commandId: 'bizdev_playbooks.strategy_version.create_draft',
      input: { strategyId: id },
      resourceKind: STRATEGY_RESOURCE_KIND,
      resourceId: id,
    })
    if (!outcome.ok) return outcome.response
    return NextResponse.json({ ok: true, version: serializeVersion(outcome.result) }, { status: 201 })
  } catch (err) {
    return playbookRouteErrorResponse(err, 'strategy_version.create_draft')
  }
}

export const openApi: OpenApiRouteDoc = {
  tag: bizdevPlaybooksTag,
  summary: 'Create a draft strategy version',
  methods: {
    POST: {
      summary: 'Copy the current version into a new draft',
      description: 'Creates the next draft version of a strategy from its current published version (or its latest version). Only one draft may exist per strategy.',
      responses: [
        { status: 201, description: 'Draft version created', schema: z.object({ ok: z.literal(true), version: z.object({ id: z.string().uuid() }).passthrough() }) },
        { status: 404, description: 'Strategy not found', schema: playbookErrorSchema },
        { status: 409, description: 'A draft already exists (`draft_exists`)', schema: playbookErrorSchema },
      ],
    },
  },
}
