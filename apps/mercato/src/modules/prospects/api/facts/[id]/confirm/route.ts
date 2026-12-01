import { NextResponse } from 'next/server'
import { z } from 'zod'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { readJsonSafe } from '@open-mercato/shared/lib/http/readJsonSafe'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { PROSPECT_FACT_RESOURCE_KIND } from '../../../../data/constants'
import { factConfirmSchema } from '../../../../data/validators'
import {
  readRouteId,
  resolveProspectsRouteContext,
  runGuardedCommand,
  toProspectsErrorResponse,
  toRecord,
} from '../../../../lib/routeContext'
import { actionOpenApi } from '../../../openapi'

export const metadata = {
  POST: { requireAuth: true, requireFeatures: ['prospects.facts.confirm'] },
}

type RouteContext = { params: Promise<{ id?: string }> }

const bodySchema = factConfirmSchema.omit({ id: true })

export async function POST(req: Request, routeCtx: RouteContext) {
  try {
    const context = await resolveProspectsRouteContext(req)
    const id = await readRouteId(routeCtx?.params)
    if (!id) throw new CrudHttpError(404, { error: context.translate('prospects.errors.factNotFound', 'Fact not found') })
    const body = bodySchema.parse(toRecord(await readJsonSafe(req, {})))
    const outcome = await runGuardedCommand<{ factId: string }>({
      req,
      context,
      commandId: 'prospects.fact.confirm',
      resourceKind: PROSPECT_FACT_RESOURCE_KIND,
      resourceId: id,
      operation: 'custom',
      input: { ...body, id },
    })
    if (!outcome.ok) return outcome.response
    return NextResponse.json({ ok: true, id: outcome.result.factId })
  } catch (err) {
    return toProspectsErrorResponse(err, 'prospects.fact.confirm')
  }
}

export const openApi: OpenApiRouteDoc = actionOpenApi({
  summary: 'Confirm a Likely fact',
  description: "Confirms a Likely fact, optionally editing value, source URL or observed date. Emits prospects.fact.confirmed and re-scores the company's prospects. Honors the optimistic-lock header for the fact updatedAt.",
  body: bodySchema,
  response: z.object({ ok: z.literal(true), id: z.string().uuid() }),
  errors: [
    { status: 404, description: 'Fact not found' },
    { status: 409, description: 'Optimistic lock conflict' },
    { status: 422, description: 'Fact is not in a state that allows this action' },
  ],
})
