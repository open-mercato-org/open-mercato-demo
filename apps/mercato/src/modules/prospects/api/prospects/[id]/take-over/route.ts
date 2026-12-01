import { NextResponse } from 'next/server'
import { z } from 'zod'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { readJsonSafe } from '@open-mercato/shared/lib/http/readJsonSafe'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { PROSPECT_RESOURCE_KIND } from '../../../../data/constants'
import { takeOverSchema } from '../../../../data/validators'
import {
  readRouteId,
  resolveProspectsRouteContext,
  runGuardedCommand,
  toProspectsErrorResponse,
  toRecord,
} from '../../../../lib/routeContext'
import { actionOpenApi } from '../../../openapi'

export const metadata = {
  POST: { requireAuth: true, requireFeatures: ['prospects.ownership.take_over'] },
}

type RouteContext = { params: Promise<{ id?: string }> }

const bodySchema = takeOverSchema.omit({ id: true })

export async function POST(req: Request, routeCtx: RouteContext) {
  try {
    const context = await resolveProspectsRouteContext(req)
    const id = await readRouteId(routeCtx?.params)
    if (!id) throw new CrudHttpError(404, { error: context.translate('prospects.errors.prospectNotFound', 'Prospect not found') })
    const body = bodySchema.parse(toRecord(await readJsonSafe(req, {})))
    const outcome = await runGuardedCommand<Record<string, unknown>>({
      req,
      context,
      commandId: 'prospects.prospect.take_over',
      resourceKind: PROSPECT_RESOURCE_KIND,
      resourceId: id,
      operation: 'custom',
      input: { ...body, id },
    })
    if (!outcome.ok) return outcome.response
    return NextResponse.json({ ok: true, id, ...outcome.result })
  } catch (err) {
    return toProspectsErrorResponse(err, 'prospects.prospect.take_over')
  }
}

export const openApi: OpenApiRouteDoc = actionOpenApi({
  summary: 'Take over a prospect',
  description: "Makes the caller (or, for managers with prospects.ownership.reassign, the given ownerUserId) the owner of the CRM person. Allowed when the caller has a stronger connection to the person than the current owner. The reason is required and audited. Emits prospects.prospect.owner_changed.",
  body: bodySchema,
  response: z.object({ ok: z.literal(true), id: z.string().uuid() }).passthrough(),
  errors: [{ status: 403, description: 'not_warmer — the caller is not warmer than the current owner' }, { status: 409, description: 'version_conflict — optimistic lock conflict' }, { status: 422, description: 'already_owner' }],
})
