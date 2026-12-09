/**
 * WMS Module — Workflow Integration
 *
 * Declares which WMS commands a workflow's UPDATE_ENTITY activity (and an
 * Agent Orchestrator proposal executed through the effector) MAY run. A
 * declaration here is a CANDIDATE, not a grant: it is off for every tenant
 * until an administrator ticks it in Workflow settings, and the acting user
 * must still hold the declared features at execution time. No entry carries
 * `defaultEnabled`.
 *
 * Only the lot update is declared: setting a lot's status (for example to
 * `hold` after a quality alert) converges under retries and is reversible.
 * Stock movements, reservations and adjustments are not declared.
 */

import { createWorkflowsModuleConfig } from '@open-mercato/shared/modules/workflows'
import { registerWorkflowSafeCommands } from '@open-mercato/shared/modules/workflows/safe-commands'

registerWorkflowSafeCommands([
  {
    commandId: 'wms.lots.update',
    requiredFeatures: ['wms.manage_inventory'],
    labelKey: 'wms.workflows.commands.lots.update',
  },
])

export const workflowsConfig = createWorkflowsModuleConfig({
  moduleId: 'wms',
  workflows: [],
})

export default workflowsConfig
