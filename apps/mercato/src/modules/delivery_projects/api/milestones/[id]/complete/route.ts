import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { createMilestoneTransitionHandler, milestoneTransitionOpenApi } from '../../../../lib/milestoneTransitionRoute'

export const metadata = {
  POST: { requireAuth: true, requireFeatures: ['delivery_projects.manage'] },
}

export const POST = createMilestoneTransitionHandler('delivery_projects.milestone.complete')

export const openApi: OpenApiRouteDoc = milestoneTransitionOpenApi(
  'Complete a project milestone',
  'Marks the milestone done and records who completed it and when. Idempotent for an already completed milestone. Honors the optimistic-lock header for the milestone `updatedAt`.',
)
