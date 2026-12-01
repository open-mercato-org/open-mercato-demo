import { createWorkflowsModuleConfig } from '@open-mercato/shared/modules/workflows'
import { registerWorkflowSafeCommands } from '@open-mercato/core/modules/workflows/lib/workflow-safe-commands'

registerWorkflowSafeCommands([
  {
    commandId: 'prospects.company.add',
    requiredFeatures: ['prospects.companies.manage'],
    labelKey: 'prospects.workflows.commands.companyAdd',
  },
  {
    commandId: 'prospects.fact.record',
    requiredFeatures: ['prospects.facts.manage'],
    labelKey: 'prospects.workflows.commands.factRecord',
  },
  {
    commandId: 'prospects.seat.set',
    requiredFeatures: ['prospects.seats.manage'],
    labelKey: 'prospects.workflows.commands.seatSet',
  },
])

export const workflowsConfig = createWorkflowsModuleConfig({
  moduleId: 'prospects',
  workflows: [],
})

export default workflowsConfig
