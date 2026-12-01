import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { readJsonSafe } from '@open-mercato/shared/lib/http/readJsonSafe'
import { LIMITS } from '../../../../data/validators'
import { STRATEGY_VERSION_RESOURCE_KIND } from '../../../../commands/shared'
import type { PublishVersionResult } from '../../../../commands/strategyVersions'
import { serializeVersion } from '../../../../lib/serialization'
import { executePlaybookCommand, playbookRouteErrorResponse } from '../../../../lib/routeContext'
import { bizdevPlaybooksTag, playbookErrorSchema } from '../../../openapi'

export const metadata = {
  POST: { requireAuth: true, requireFeatures: ['bizdev_playbooks.strategies.publish'] },
}

type RouteContext = { params: Promise<{ id?: string }> }

const paramsSchema = z.object({ id: z.string().uuid() })
const bodySchema = z.object({ changelog: z.string().trim().max(LIMITS.changelog).nullable().optional() })

const publishResponseSchema = z.object({
  ok: z.literal(true),
  version: z.object({ id: z.string().uuid(), status: z.literal('published') }).passthrough(),
  previousVersionId: z.string().uuid().nullable(),
  changedFields: z.array(z.string()),
})

export async function POST(req: Request, routeCtx: RouteContext) {
  try {
    const { id } = paramsSchema.parse(await routeCtx.params)
    const body = bodySchema.parse((await readJsonSafe<Record<string, unknown>>(req, {})) ?? {})
    const outcome = await executePlaybookCommand<PublishVersionResult>(req, {
      commandId: 'bizdev_playbooks.strategy_version.publish',
      input: { id, ...(body.changelog !== undefined ? { changelog: body.changelog } : {}) },
      resourceKind: STRATEGY_VERSION_RESOURCE_KIND,
      resourceId: id,
    })
    if (!outcome.ok) return outcome.response
    return NextResponse.json({
      ok: true,
      version: serializeVersion(outcome.result.version),
      previousVersionId: outcome.result.previousVersionId,
      changedFields: outcome.result.changedFields,
    })
  } catch (err) {
    return playbookRouteErrorResponse(err, 'strategy_version.publish')
  }
}

export const openApi: OpenApiRouteDoc = {
  tag: bizdevPlaybooksTag,
  summary: 'Publish a draft strategy version',
  methods: {
    POST: {
      summary: 'Publish a draft version',
      description:
        'Supersedes the previously published version, points the strategy at this version and emits `bizdev_playbooks.strategy_version.published` with the changed fields. Send the optimistic-lock header with the version `updatedAt`.',
      requestBody: { contentType: 'application/json', schema: bodySchema },
      responses: [
        { status: 200, description: 'Version published', schema: publishResponseSchema },
        { status: 404, description: 'Version not found', schema: playbookErrorSchema },
        { status: 409, description: 'Identical to the published version (`no_changes`), not a draft, or changed by someone else', schema: playbookErrorSchema },
        { status: 422, description: 'The version content is not publishable (`validation_failed`)', schema: playbookErrorSchema },
      ],
    },
  },
}
