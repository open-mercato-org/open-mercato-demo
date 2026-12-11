import type { ModuleSetupConfig } from '@open-mercato/shared/modules/setup'

const DESK_FEATURES = [
  'selena_demo.view',
  'selena_demo.inbox.send',
  'selena_demo.claims.process',
  'warranty_claims.claim.view',
  'warranty_claims.claim.create',
  'warranty_claims.claim.manage',
  'customers.companies.view',
  'customers.people.view',
  'catalog.products.view',
  'sales.orders.view',
  'sales.invoices.manage',
  'wms.view',
  'attachments.view',
  'dashboards.view',
  'notifications.view',
  'messages.view',
  'messages.compose',
  'messages.email',
  'workflows.view',
  'workflows.view_tasks',
  'workflows.tasks.view',
  'workflows.tasks.claim',
  'workflows.tasks.complete',
  'workflows.instances.view',
  'agent_orchestrator.agents.view',
  'agent_orchestrator.proposals.view',
  'agent_orchestrator.proposals.dispose',
  'agent_orchestrator.trace.view',
  'agent_orchestrator.processes.view',
  'audit_logs.view_tenant',
  'ai_assistant.view',
  'ai_assistant.conversations.share',
  'ai_assistant.pending_actions.approve',
  'ai_assistant.runs.view',
]

export const setup: ModuleSetupConfig = {
  defaultRoleFeatures: {
    superadmin: ['selena_demo.*'],
    admin: ['selena_demo.*'],
    technical_advisor: DESK_FEATURES,
    quality_manager: [
      ...DESK_FEATURES,
      'sales.credit_memos.manage',
      'sales.orders.manage',
      'wms.manage_inventory',
    ],
  },
}

export default setup
