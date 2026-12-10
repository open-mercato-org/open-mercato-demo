import { createWorkflowsModuleConfig } from '@open-mercato/shared/modules/workflows'
import { registerWorkflowSafeCommands } from '@open-mercato/shared/modules/workflows/safe-commands'
import {
  registerTaskEntityAclRequirements,
  registerTaskEntityLinkBuilders,
} from '@open-mercato/core/modules/workflows/lib/task-entity-registry'
import { SELENA_CLAIM_TASK_ENTITY_TYPE, SELENA_OWN_WORKFLOW_COMMAND_FEATURES, SELENA_OWN_WORKFLOW_COMMANDS } from './lib/constants'

registerWorkflowSafeCommands(
  SELENA_OWN_WORKFLOW_COMMANDS.map((command) => ({
    commandId: command.commandId,
    requiredFeatures: SELENA_OWN_WORKFLOW_COMMAND_FEATURES,
    labelKey: command.labelKey,
  })),
)

registerTaskEntityAclRequirements([
  { entityId: SELENA_CLAIM_TASK_ENTITY_TYPE, view: ['warranty_claims.claim.view'] },
])
registerTaskEntityLinkBuilders([
  { entityId: SELENA_CLAIM_TASK_ENTITY_TYPE, buildHref: (recordId) => `/backend/warranty_claims/${encodeURIComponent(recordId)}` },
])

export const workflowsConfig = createWorkflowsModuleConfig({
  moduleId: 'selena_demo',
  workflows: [],
})

export default workflowsConfig
