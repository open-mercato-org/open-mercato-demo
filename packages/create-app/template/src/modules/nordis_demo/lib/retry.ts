import type { EntityManager } from '@mikro-orm/postgresql'
import type { AwilixContainer } from 'awilix'
import { findOneWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { WorkflowInstance } from '@open-mercato/core/modules/workflows/data/entities'
import { executeWorkflow } from '@open-mercato/core/modules/workflows/lib/workflow-executor'
import { executeStep } from '@open-mercato/core/modules/workflows/lib/step-handler'
import { reopenWorkflowInstance } from '@open-mercato/core/modules/workflows/lib/business-key-ownership'
import { queryRows, readStringColumn } from './db'

export type NordisRetryResult = { instanceId: string; workflowId: string; status: string }

export async function retryFailedNordisWorkflows(params: {
  em: EntityManager
  container: AwilixContainer
  tenantId: string
  instanceId?: string
}): Promise<NordisRetryResult[]> {
  const { em, container, tenantId, instanceId } = params
  const rows = instanceId
    ? await queryRows<Record<string, unknown>>(
        em,
        `select w.id, w.organization_id from workflow_instances w
          where w.tenant_id = ? and w.id = ? and w.workflow_id like 'nordis_demo_%' and w.deleted_at is null
            and (w.status = 'FAILED' or (w.status = 'PAUSED'
              and not exists (select 1 from user_tasks t where t.workflow_instance_id = w.id and t.status in ('PENDING', 'IN_PROGRESS'))
              and not exists (select 1 from agent_proposals p where p.workflow_instance_id = w.id and p.disposition = 'pending')))`,
        [tenantId, instanceId],
      )
    : await queryRows<Record<string, unknown>>(
        em,
        `select id, organization_id from workflow_instances
          where tenant_id = ? and status = 'FAILED' and workflow_id like 'nordis_demo_%' and deleted_at is null
          order by created_at asc`,
        [tenantId],
      )
  const results: NordisRetryResult[] = []
  for (const row of rows) {
    const organizationId = readStringColumn(row, 'organization_id')
    const instanceEm = em.fork()
    const instance = await findOneWithDecryption(instanceEm, WorkflowInstance, { id: String(row.id), tenantId, organizationId })
    if (!instance) continue
    const failedStepId = instance.currentStepId
    await reopenWorkflowInstance(instanceEm, instance, {
      reopen: () => {
        instance.status = 'RUNNING'
        instance.pendingTransition = null
        instance.retryCount = (instance.retryCount || 0) + 1
        instance.errorMessage = null
        instance.errorDetails = null
        instance.updatedAt = new Date()
      },
    })
    if (failedStepId) {
      await executeStep(instanceEm, instance, failedStepId, { workflowContext: instance.context || {} }, container)
    }
    await executeWorkflow(instanceEm, container, instance.id)
    await instanceEm.refresh(instance)
    results.push({ instanceId: instance.id, workflowId: instance.workflowId, status: instance.status })
  }
  return results
}
