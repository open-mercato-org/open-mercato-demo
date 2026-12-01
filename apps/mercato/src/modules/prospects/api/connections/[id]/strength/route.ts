import { NextResponse } from 'next/server'
import { z } from 'zod'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { readJsonSafe } from '@open-mercato/shared/lib/http/readJsonSafe'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { PROSPECT_CONNECTION_RESOURCE_KIND } from '../../../../data/constants'
import { connectionStrengthSchema } from '../../../../data/validators'
import {
  readRouteId,
  resolveProspectsRouteContext,
  runGuardedCommand,
  toProspectsErrorResponse,
  toRecord,
} from '../../../../lib/routeContext'
import { actionOpenApi } from '../../../openapi'

export const metadata = {
  POST: { requireAuth: true, requireFeatures: ['prospects.connections.import'] },
}

type RouteContext = { params: Promise<{ id?: string }> }

const bodySchema = connectionStrengthSchema.omit({ id: true })

export async function POST(req: Request, routeCtx: RouteContext) {
  try {
    const context = await resolveProspectsRouteContext(req)
    const id = await readRouteId(routeCtx?.params)
    if (!id) throw new CrudHttpError(404, { error: context.translate('prospects.errors.connectionNotFound', 'Connection not found') })
    const body = bodySchema.parse(toRecord(await readJsonSafe(req, {})))
    const outcome = await runGuardedCommand<{ connectionId: string; strength: string }>({
      req,
      context,
      commandId: 'prospects.connection.update_strength',
      resourceKind: PROSPECT_CONNECTION_RESOURCE_KIND,
      resourceId: id,
      operation: 'update',
      input: { ...body, id },
    })
    if (!outcome.ok) return outcome.response
    return NextResponse.json({ ok: true, id: outcome.result.connectionId, strength: outcome.result.strength })
  } catch (err) {
    return toProspectsErrorResponse(err, 'prospects.connection.update_strength')
  }
}

export const openApi: OpenApiRouteDoc = actionOpenApi({
  summary: 'Change my connection strength',
  description: 'Changes the strength of one of the caller\'s own team connections (knows_well, knows, met).',
  body: bodySchema,
  response: z.object({ ok: z.literal(true), id: z.string().uuid(), strength: z.string() }),
  errors: [
    { status: 403, description: 'Not the caller\'s own connection' },
    { status: 404, description: 'Connection not found' },
    { status: 409, description: 'Optimistic lock conflict' },
  ],
})
