import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { createMilestoneTransitionHandler, milestoneTransitionOpenApi } from '../../../../lib/milestoneTransitionRoute'

export const metadata = {
  POST: { requireAuth: true, requireFeatures: ['delivery_projects.manage'] },
}

export const POST = createMilestoneTransitionHandler('delivery_projects.milestone.reopen')

export const openApi: OpenApiRouteDoc = milestoneTransitionOpenApi(
  'Reopen a project milestone',
  'Sets the milestone back to open and clears the completion stamp. Honors the optimistic-lock header for the milestone `updatedAt`.',
)
