import { z } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { DRAFT_RESOURCE_KIND } from '../../../../data/constants'
import { draftDiscardSchema, type DraftDiscardInput } from '../../../../data/validators'
import { createIdActionHandler } from '../../../../lib/actionRoute'
import { actionRouteOpenApi } from '../../../openapi'

export const metadata = {
  POST: { requireAuth: true, requireFeatures: ['outreach.drafts.manage'] },
}

export const POST = createIdActionHandler<DraftDiscardInput, { id: string; status: string }>({
  commandId: 'outreach.draft.discard',
  resourceKind: DRAFT_RESOURCE_KIND,
  idField: 'id',
  notFoundKey: 'outreach.errors.draftNotFound',
  schema: draftDiscardSchema,
  respond: (result) => ({ id: result.id, status: result.status }),
})

export const openApi: OpenApiRouteDoc = actionRouteOpenApi({
  summary: 'Discard an outreach draft',
  description: 'Marks a pending or approved draft as discarded. Honors the optimistic-lock header.',
  requestSchema: z.object({ reason: z.string().max(500).optional() }),
  responseSchema: z.object({ ok: z.literal(true), id: z.string().uuid(), status: z.string() }),
  errors: [
    { status: 404, description: 'Draft not found' },
    { status: 409, description: '`draft_not_active` or optimistic-lock conflict' },
  ],
})
