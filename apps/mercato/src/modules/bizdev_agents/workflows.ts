import { createWorkflowsModuleConfig } from '@open-mercato/shared/modules/workflows'
import { registerWorkflowFunctions } from '@open-mercato/core/modules/workflows/lib/workflow-function-registry'

registerWorkflowFunctions([
  { name: 'bizdev_agents.scout_prepare', labelKey: 'bizdev_agents.workflowFunctions.scoutPrepare' },
  { name: 'bizdev_agents.scout_persist', labelKey: 'bizdev_agents.workflowFunctions.scoutPersist' },
  { name: 'bizdev_agents.research_prepare', labelKey: 'bizdev_agents.workflowFunctions.researchPrepare' },
  { name: 'bizdev_agents.research_persist', labelKey: 'bizdev_agents.workflowFunctions.researchPersist' },
  { name: 'bizdev_agents.draft_prepare', labelKey: 'bizdev_agents.workflowFunctions.draftPrepare' },
  { name: 'bizdev_agents.draft_finalize', labelKey: 'bizdev_agents.workflowFunctions.draftFinalize' },
  { name: 'bizdev_agents.record_failure', labelKey: 'bizdev_agents.workflowFunctions.recordFailure' },
])

export const workflowsConfig = createWorkflowsModuleConfig({
  moduleId: 'bizdev_agents',
  workflows: [],
})

export default workflowsConfig
