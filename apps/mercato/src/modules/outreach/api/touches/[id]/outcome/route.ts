import { z } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { TOUCH_OUTCOMES, TOUCH_RESOURCE_KIND } from '../../../../data/constants'
import { touchOutcomeUpdateSchema, type TouchOutcomeUpdateInput } from '../../../../data/validators'
import type { TouchOutcomeResult } from '../../../../commands/touches'
import { createIdActionHandler } from '../../../../lib/actionRoute'
import { actionRouteOpenApi } from '../../../openapi'

export const metadata = {
  POST: { requireAuth: true, requireFeatures: ['outreach.touches.log'] },
}

export const POST = createIdActionHandler<TouchOutcomeUpdateInput, TouchOutcomeResult>({
  commandId: 'outreach.touch.record_outcome',
  resourceKind: TOUCH_RESOURCE_KIND,
  idField: 'id',
  notFoundKey: 'outreach.errors.touchNotFound',
  schema: touchOutcomeUpdateSchema,
  respond: (result) => ({ id: result.id, outcome: result.outcome, outreachState: result.outreachState }),
})

export const openApi: OpenApiRouteDoc = actionRouteOpenApi({
  summary: 'Log the outcome of a touch',
  description:
    'Updates the outcome of an existing touch, e.g. a pending connection request that was accepted. Moves the prospect outreach state through `prospects.prospect.set_outreach_state`; `call_booked` converts the prospect and emits `outreach.call.booked`. Owner or operator only.',
  requestSchema: z.object({ outcome: z.enum(TOUCH_OUTCOMES), note: z.string().max(1000).optional() }),
  responseSchema: z.object({ ok: z.literal(true), id: z.string().uuid(), outcome: z.string(), outreachState: z.string().nullable() }),
  errors: [
    { status: 403, description: '`not_owner_or_operator` or `agent_not_allowed`' },
    { status: 404, description: 'Touch not found' },
    { status: 409, description: '`connection_pending` (another pending connection request) or optimistic-lock conflict' },
    { status: 422, description: '`invalid_outcome_transition`' },
  ],
})
