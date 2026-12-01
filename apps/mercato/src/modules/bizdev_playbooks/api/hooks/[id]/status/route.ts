import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { readJsonSafe } from '@open-mercato/shared/lib/http/readJsonSafe'
import { hookStatusSchema } from '../../../../data/validators'
import { HOOK_RESOURCE_KIND } from '../../../../commands/shared'
import type { HookStatusChangeResult } from '../../../../commands/hooks'
import { serializeHook } from '../../../../lib/serialization'
import { executePlaybookCommand, playbookRouteErrorResponse } from '../../../../lib/routeContext'
import { bizdevPlaybooksTag, playbookErrorSchema } from '../../../openapi'

export const metadata = {
  POST: { requireAuth: true, requireFeatures: ['bizdev_playbooks.hooks.publish'] },
}

type RouteContext = { params: Promise<{ id?: string }> }

const paramsSchema = z.object({ id: z.string().uuid() })
const bodySchema = z.object({ status: hookStatusSchema })

const statusResponseSchema = z.object({
  ok: z.literal(true),
  changed: z.boolean(),
  previousStatus: hookStatusSchema,
  hook: z.object({ id: z.string().uuid(), status: hookStatusSchema }).passthrough(),
})

export async function POST(req: Request, routeCtx: RouteContext) {
  try {
    const { id } = paramsSchema.parse(await routeCtx.params)
    const body = bodySchema.parse((await readJsonSafe<Record<string, unknown>>(req, {})) ?? {})
    const outcome = await executePlaybookCommand<HookStatusChangeResult>(req, {
      commandId: 'bizdev_playbooks.hook.set_status',
      input: { id, status: body.status },
      resourceKind: HOOK_RESOURCE_KIND,
      resourceId: id,
    })
    if (!outcome.ok) return outcome.response
    return NextResponse.json({
      ok: true,
      changed: outcome.result.changed,
      previousStatus: outcome.result.previousStatus,
      hook: serializeHook(outcome.result.hook),
    })
  } catch (err) {
    return playbookRouteErrorResponse(err, 'hook.set_status')
  }
}

export const openApi: OpenApiRouteDoc = {
  tag: bizdevPlaybooksTag,
  summary: 'Change hook status',
  methods: {
    POST: {
      summary: 'Move a hook between draft, live and retired',
      description:
        'Going live requires a published case URL, at least one figure, a non-empty use_when, at least one channel and a template whose `{{figure.*}}` keys exist. Emits `bizdev_playbooks.hook.updated`. Send the optimistic-lock header with the hook `updatedAt`.',
      requestBody: { contentType: 'application/json', schema: bodySchema },
      responses: [
        { status: 200, description: 'Status applied (or unchanged)', schema: statusResponseSchema },
        { status: 404, description: 'Hook not found', schema: playbookErrorSchema },
        {
          status: 422,
          description: 'Not publishable (`hook_not_publishable`, with `missing` items)',
          schema: playbookErrorSchema.extend({ missing: z.array(z.string()).optional() }),
        },
      ],
    },
  },
}
