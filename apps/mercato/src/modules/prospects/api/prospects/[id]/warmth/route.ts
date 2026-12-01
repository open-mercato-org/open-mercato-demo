import { NextResponse } from 'next/server'
import { z } from 'zod'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { readJsonSafe } from '@open-mercato/shared/lib/http/readJsonSafe'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { PROSPECT_RESOURCE_KIND } from '../../../../data/constants'
import { warmthSetSchema } from '../../../../data/validators'
import {
  readRouteId,
  resolveProspectsRouteContext,
  runGuardedCommand,
  toProspectsErrorResponse,
  toRecord,
} from '../../../../lib/routeContext'
import { actionOpenApi } from '../../../openapi'

export const metadata = {
  POST: { requireAuth: true, requireFeatures: ['prospects.warmth.set'] },
}

type RouteContext = { params: Promise<{ id?: string }> }

const bodySchema = warmthSetSchema.omit({ id: true })

export async function POST(req: Request, routeCtx: RouteContext) {
  try {
    const context = await resolveProspectsRouteContext(req)
    const id = await readRouteId(routeCtx?.params)
    if (!id) throw new CrudHttpError(404, { error: context.translate('prospects.errors.prospectNotFound', 'Prospect not found') })
    const body = bodySchema.parse(toRecord(await readJsonSafe(req, {})))
    const outcome = await runGuardedCommand<Record<string, unknown>>({
      req,
      context,
      commandId: 'prospects.prospect.set_warmth',
      resourceKind: PROSPECT_RESOURCE_KIND,
      resourceId: id,
      operation: 'custom',
      input: { ...body, id },
    })
    if (!outcome.ok) return outcome.response
    return NextResponse.json({ ok: true, id, ...outcome.result })
  } catch (err) {
    return toProspectsErrorResponse(err, 'prospects.prospect.set_warmth')
  }
}

export const openApi: OpenApiRouteDoc = actionOpenApi({
  summary: 'Set the warmth ladder',
  description: "Sets the owner's ladder decision (advocate, ally, acquaintance, connected, cold) or clears it (null) to fall back to the derived warmth. Re-scores the prospect.",
  body: bodySchema,
  response: z.object({ ok: z.literal(true), id: z.string().uuid() }).passthrough(),
  errors: [{ status: 403, description: 'not_owner' }, { status: 409, description: 'Optimistic lock conflict' }],
})
