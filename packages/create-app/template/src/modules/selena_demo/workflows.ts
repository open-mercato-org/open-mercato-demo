import { createWorkflowsModuleConfig } from '@open-mercato/shared/modules/workflows'
import { registerWorkflowSafeCommands } from '@open-mercato/shared/modules/workflows/safe-commands'
import { SELENA_OWN_WORKFLOW_COMMAND_FEATURES, SELENA_OWN_WORKFLOW_COMMANDS } from './lib/constants'

registerWorkflowSafeCommands(
  SELENA_OWN_WORKFLOW_COMMANDS.map((command) => ({
    commandId: command.commandId,
    requiredFeatures: SELENA_OWN_WORKFLOW_COMMAND_FEATURES,
    labelKey: command.labelKey,
  })),
)

export const workflowsConfig = createWorkflowsModuleConfig({
  moduleId: 'selena_demo',
  workflows: [],
})

export default workflowsConfig
