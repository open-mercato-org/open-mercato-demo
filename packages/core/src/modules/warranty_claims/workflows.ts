/**
 * Warranty Claims Module — Workflow Integration
 *
 * Declares which claim commands a workflow's UPDATE_ENTITY activity (and an
 * Agent Orchestrator proposal executed through the effector) MAY run. A
 * declaration here is a CANDIDATE, not a grant: it is off for every tenant
 * until an administrator ticks it in Workflow settings, and the acting user
 * must still hold the declared features at execution time. None of these
 * entries carry `defaultEnabled` — see
 * `packages/core/src/modules/workflows/lib/workflow-safe-commands.ts`.
 *
 * Lifecycle moves stay behind `warranty_claims.claim.transition`, which
 * validates against `CLAIM_STATUS_TRANSITIONS` and enforces the claim's
 * optimistic lock. The credit memo and replacement order bridges are
 * idempotent per claim (they refuse a second document for the same claim) and
 * additionally require the sales feature their HTTP routes require.
 */

import { createWorkflowsModuleConfig } from '@open-mercato/shared/modules/workflows'
import { registerWorkflowSafeCommands } from '@open-mercato/shared/modules/workflows/safe-commands'

registerWorkflowSafeCommands([
  {
    commandId: 'warranty_claims.claim.transition',
    requiredFeatures: ['warranty_claims.claim.manage'],
    labelKey: 'warranty_claims.workflows.commands.claim.transition',
  },
  {
    commandId: 'warranty_claims.claim.comment',
    requiredFeatures: ['warranty_claims.claim.manage'],
    labelKey: 'warranty_claims.workflows.commands.claim.comment',
  },
  {
    commandId: 'warranty_claims.claim.escalate',
    requiredFeatures: ['warranty_claims.claim.manage'],
    labelKey: 'warranty_claims.workflows.commands.claim.escalate',
  },
  {
    commandId: 'warranty_claims.claim.create_credit_memo',
    requiredFeatures: ['warranty_claims.claim.manage', 'sales.credit_memos.manage'],
    labelKey: 'warranty_claims.workflows.commands.claim.createCreditMemo',
  },
  {
    commandId: 'warranty_claims.claim.create_replacement_order',
    requiredFeatures: ['warranty_claims.claim.manage', 'sales.orders.manage'],
    labelKey: 'warranty_claims.workflows.commands.claim.createReplacementOrder',
  },
])

export const workflowsConfig = createWorkflowsModuleConfig({
  moduleId: 'warranty_claims',
  workflows: [],
})

export default workflowsConfig
