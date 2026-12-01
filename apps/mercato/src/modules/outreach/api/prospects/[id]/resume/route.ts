import { z } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { HOLD_RESOURCE_KIND } from '../../../../data/constants'
import { prospectResumeSchema, type ProspectResumeInput } from '../../../../data/validators'
import { createIdActionHandler } from '../../../../lib/actionRoute'
import { actionRouteOpenApi } from '../../../openapi'

export const metadata = {
  POST: { requireAuth: true, requireFeatures: ['outreach.prospects.resume'] },
}

export const POST = createIdActionHandler<ProspectResumeInput, { prospectId: string; outreachState: string }>({
  commandId: 'outreach.prospect.resume',
  resourceKind: HOLD_RESOURCE_KIND,
  idField: 'prospectId',
  notFoundKey: 'outreach.errors.prospectNotFound',
  schema: prospectResumeSchema,
  respond: (result) => ({ prospectId: result.prospectId, outreachState: result.outreachState }),
})

export const openApi: OpenApiRouteDoc = actionRouteOpenApi({
  summary: 'Resume outreach for an on-hold prospect',
  description:
    'Moves an on-hold prospect back to `active`. Allowed for the prospect owner or a manager (`prospects.ownership.reassign`). The unanswered counter restarts after the hold.',
  requestSchema: z.object({ reason: z.string().max(500).optional() }),
  responseSchema: z.object({ ok: z.literal(true), prospectId: z.string().uuid(), outreachState: z.string() }),
  errors: [
    { status: 403, description: '`not_owner_or_manager` or `agent_not_allowed`' },
    { status: 404, description: 'Prospect not found' },
    { status: 409, description: '`not_on_hold`' },
  ],
})
