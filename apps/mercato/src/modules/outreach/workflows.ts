import { createWorkflowsModuleConfig } from '@open-mercato/shared/modules/workflows'
import { registerWorkflowSafeCommands } from '@open-mercato/core/modules/workflows/lib/workflow-safe-commands'

registerWorkflowSafeCommands([
  {
    commandId: 'outreach.draft.create',
    requiredFeatures: ['outreach.drafts.create'],
    labelKey: 'outreach.workflows.commands.draftCreate',
  },
])

export const workflowsConfig = createWorkflowsModuleConfig({
  moduleId: 'outreach',
  workflows: [],
})

export default workflowsConfig
