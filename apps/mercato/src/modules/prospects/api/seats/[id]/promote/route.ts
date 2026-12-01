import { NextResponse } from 'next/server'
import { z } from 'zod'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { PROSPECT_SEAT_RESOURCE_KIND } from '../../../../data/constants'
import { seatPromoteSchema } from '../../../../data/validators'
import {
  readRouteId,
  resolveProspectsRouteContext,
  runGuardedCommand,
  toProspectsErrorResponse,
} from '../../../../lib/routeContext'
import { actionOpenApi } from '../../../openapi'

export const metadata = {
  POST: { requireAuth: true, requireFeatures: ['prospects.seats.manage'] },
}

type RouteContext = { params: Promise<{ id?: string }> }

export async function POST(req: Request, routeCtx: RouteContext) {
  try {
    const context = await resolveProspectsRouteContext(req)
    const id = await readRouteId(routeCtx?.params)
    if (!id) throw new CrudHttpError(404, { error: context.translate('prospects.errors.seatNotFound', 'Seat not found') })
    const input = seatPromoteSchema.parse({ id })
    const outcome = await runGuardedCommand<{ seatId: string }>({
      req,
      context,
      commandId: 'prospects.seat.promote',
      resourceKind: PROSPECT_SEAT_RESOURCE_KIND,
      resourceId: id,
      operation: 'custom',
      input,
    })
    if (!outcome.ok) return outcome.response
    return NextResponse.json({ ok: true, id: outcome.result.seatId })
  } catch (err) {
    return toProspectsErrorResponse(err, 'prospects.seat.promote')
  }
}

export const openApi: OpenApiRouteDoc = actionOpenApi({
  summary: 'Promote a backup seat',
  description: "Swaps a backup seat with the champion (rank 1). Honors the optimistic-lock header for the seat updatedAt.",
  body: z.object({}),
  response: z.object({ ok: z.literal(true), id: z.string().uuid() }),
  errors: [
    { status: 404, description: 'Seat not found' },
    { status: 409, description: 'Optimistic lock conflict or rank taken' },
    { status: 422, description: 'Seat is already the champion' },
  ],
})
