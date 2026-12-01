import { z } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { DRAFT_RESOURCE_KIND } from '../../../../data/constants'
import { draftApproveSchema, type DraftApproveInput } from '../../../../data/validators'
import { createIdActionHandler } from '../../../../lib/actionRoute'
import { actionRouteOpenApi } from '../../../openapi'

export const metadata = {
  POST: { requireAuth: true, requireFeatures: ['outreach.drafts.approve'] },
}

export const POST = createIdActionHandler<DraftApproveInput, { id: string; status: string }>({
  commandId: 'outreach.draft.approve',
  resourceKind: DRAFT_RESOURCE_KIND,
  idField: 'id',
  notFoundKey: 'outreach.errors.draftNotFound',
  schema: draftApproveSchema,
  respond: (result) => ({ id: result.id, status: result.status }),
})

export const openApi: OpenApiRouteDoc = actionRouteOpenApi({
  summary: 'Approve an outreach draft',
  description:
    'The one human gate. Only the prospect owner (CRM person owner) or the delegated operator can approve; agent principals never can. Re-runs every guard including the hook matcher, records `approvedByUserId`/`approvedAt` and emits `outreach.draft.approved`. Approving sends nothing. Honors the optimistic-lock header.',
  responseSchema: z.object({ ok: z.literal(true), id: z.string().uuid(), status: z.string() }),
  errors: [
    { status: 403, description: '`not_owner_or_operator` or `agent_not_allowed`' },
    { status: 404, description: 'Draft not found' },
    { status: 409, description: '`draft_not_pending`, `connection_pending`, `prospect_on_hold` or optimistic-lock conflict' },
    { status: 422, description: '`hook_not_live`, `draft_requires_confirmed_facts`, `hook_no_longer_matches`, `unlabelled_number`, `text_limit`' },
  ],
})
