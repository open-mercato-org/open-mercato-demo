import type { EntityManager } from '@mikro-orm/postgresql'
import type { AwilixContainer } from 'awilix'
import type { CommandBus, CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import type { TaskHandlerService } from '@open-mercato/core/modules/workflows/lib/task-handler'
import { findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { AgentProposal } from '@open-mercato/enterprise/modules/agent_orchestrator/data/entities'
import { claimDispositionProposalSchema, type LotAlertDecisionKey, type NordisFixtureId } from '../data/validators'
import { NORDIS_CLAIM_WORKFLOW_IDS, NORDIS_DEMO_USERS, NORDIS_ROLE_QUALITY_MANAGER, NORDIS_ROLE_TECHNICAL_ADVISOR } from './constants'
import { queryFirst, readStringColumn } from './db'
import { findUserIdByEmail } from './seedTenant'
import { NORDIS_COMMUNICATOR_AGENT_ID } from './workflowCommands'
import { readLotAlert } from './lotAlerts'

export type NordisApprovalVerdict = 'approve' | 'reject'

const NORDIS_QM_STEP_IDS = new Set(['qm_review', 'remedy_qm_review'])

export type NordisApprovalResult =
  | { kind: 'task'; stepId: string; taskId: string; verdict: NordisApprovalVerdict }
  | { kind: 'proposal'; proposalId: string; verdict: NordisApprovalVerdict }
  | { kind: 'nothing'; reason: string }

type ApprovalScope = { tenantId: string; organizationId: string }

type ApprovalTarget = {
  em: EntityManager
  container: AwilixContainer
  scope: ApprovalScope
  instanceId: string
  context: Record<string, unknown> | null
  verdict: NordisApprovalVerdict
}

async function findUserIdForRole(em: EntityManager, tenantId: string, roleName: string): Promise<string | null> {
  const user = NORDIS_DEMO_USERS.find((entry) => entry.roles.includes(roleName))
  return user ? findUserIdByEmail(em, tenantId, user.email) : null
}

function readContext(value: unknown): Record<string, unknown> | null {
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value)
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null
    } catch {
      return null
    }
  }
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null
}

function readFirstOptionId(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null
  const options = (payload as { options?: unknown }).options
  if (!Array.isArray(options)) return null
  const first: unknown = options[0]
  if (!first || typeof first !== 'object') return null
  const id = (first as { id?: unknown }).id
  return typeof id === 'string' ? id : null
}

async function disposeCommunicatorProposal(target: ApprovalTarget): Promise<NordisApprovalResult | null> {
  const { em, container, scope, instanceId, verdict } = target
  const proposals = await findWithDecryption(
    em,
    AgentProposal,
    { ...scope, workflowInstanceId: instanceId, agentId: NORDIS_COMMUNICATOR_AGENT_ID, disposition: 'pending', deletedAt: null },
    { orderBy: { createdAt: 'desc' }, limit: 1 },
    scope,
  )
  const proposal = proposals[0]
  if (!proposal) return null
  const userId = await findUserIdForRole(em, scope.tenantId, NORDIS_ROLE_TECHNICAL_ADVISOR)
  if (!userId) return { kind: 'nothing', reason: `no demo user with role ${NORDIS_ROLE_TECHNICAL_ADVISOR}` }
  const selectedOptionId = readFirstOptionId(proposal.payload)
  const ctx = {
    container,
    auth: { sub: userId, tenantId: scope.tenantId, orgId: scope.organizationId, roles: [NORDIS_ROLE_TECHNICAL_ADVISOR] },
    organizationScope: null,
    selectedOrganizationId: scope.organizationId,
    organizationIds: [scope.organizationId],
  } as CommandRuntimeContext
  const commandBus = container.resolve<CommandBus>('commandBus')
  await commandBus.execute('agent_orchestrator.proposals.dispose', {
    input: {
      proposalId: proposal.id,
      ...scope,
      userId,
      disposition: verdict === 'approve' ? 'approved' : 'rejected',
      ...(verdict === 'approve' && selectedOptionId ? { selectedOptionId } : { reason: 'Rejected from the Nordis demo CLI' }),
    },
    ctx,
  })
  return { kind: 'proposal', proposalId: proposal.id, verdict }
}

async function completeReviewTask(target: ApprovalTarget): Promise<NordisApprovalResult | null> {
  const { em, container, scope, instanceId, context, verdict } = target
  const taskRow = await queryFirst<Record<string, unknown>>(
    em,
    `select t.id, si.step_id from user_tasks t
       left join step_instances si on si.id = t.step_instance_id
      where t.tenant_id = ? and t.organization_id = ? and t.workflow_instance_id = ? and t.status in ('PENDING', 'IN_PROGRESS')
      order by t.created_at desc limit 1`,
    [scope.tenantId, scope.organizationId, instanceId],
  )
  const taskId = readStringColumn(taskRow, 'id')
  if (!taskId) return null
  const stepId = readStringColumn(taskRow, 'step_id') ?? 'unknown'
  const role = NORDIS_QM_STEP_IDS.has(stepId) ? NORDIS_ROLE_QUALITY_MANAGER : NORDIS_ROLE_TECHNICAL_ADVISOR
  const userId = await findUserIdForRole(em, scope.tenantId, role)
  if (!userId) return { kind: 'nothing', reason: `no demo user with role ${role}` }
  const decision = claimDispositionProposalSchema.safeParse(context?.decision)
  const formData: Record<string, string> = stepId === 'remedy_qm_review' ? { remedyApproval: verdict } : { approval: verdict }
  if (stepId === 'manual_review') formData.manualStatus = decision.success ? decision.data.proposedStatus : 'need_more_info'
  const taskHandler = container.resolve<TaskHandlerService>('taskHandler')
  await taskHandler.completeUserTask(em.fork(), container, { taskId, formData, userId, scope })
  return { kind: 'task', stepId, taskId, verdict }
}

export async function approveNordisClaimStep(params: {
  em: EntityManager
  container: AwilixContainer
  tenantId: string
  fixtureId: NordisFixtureId
  verdict: NordisApprovalVerdict
}): Promise<NordisApprovalResult> {
  const { em, container, tenantId, fixtureId, verdict } = params
  const claimRow = await queryFirst<Record<string, unknown>>(
    em,
    'select id, organization_id from warranty_claims where tenant_id = ? and external_ref = ? and deleted_at is null order by created_at desc limit 1',
    [tenantId, fixtureId],
  )
  const claimId = readStringColumn(claimRow, 'id')
  const organizationId = readStringColumn(claimRow, 'organization_id')
  if (!claimId || !organizationId) return { kind: 'nothing', reason: 'claim not found' }
  const scope: ApprovalScope = { tenantId, organizationId }
  const instanceRow = await queryFirst<Record<string, unknown>>(
    em,
    `select id, context from workflow_instances
      where tenant_id = ? and organization_id = ? and workflow_id in (${NORDIS_CLAIM_WORKFLOW_IDS.map(() => '?').join(', ')})
        and context ->> 'claimId' = ? and deleted_at is null
      order by created_at desc limit 1`,
    [tenantId, organizationId, ...NORDIS_CLAIM_WORKFLOW_IDS, claimId],
  )
  const instanceId = readStringColumn(instanceRow, 'id')
  if (!instanceId) return { kind: 'nothing', reason: 'workflow instance not found' }
  const target: ApprovalTarget = { em, container, scope, instanceId, context: readContext(instanceRow?.context), verdict }
  return (
    (await disposeCommunicatorProposal(target)) ??
    (await completeReviewTask(target)) ?? { kind: 'nothing', reason: 'no pending task or proposal' }
  )
}

export type NordisLotAlertApprovalResult =
  | { kind: 'task'; taskId: string; decisions: Record<LotAlertDecisionKey, NordisApprovalVerdict> }
  | { kind: 'nothing'; reason: string }

export async function approveNordisLotAlert(params: {
  em: EntityManager
  container: AwilixContainer
  tenantId: string
  lotNumber: string
  decisions: Record<LotAlertDecisionKey, NordisApprovalVerdict>
}): Promise<NordisLotAlertApprovalResult> {
  const { em, container, tenantId, lotNumber, decisions } = params
  const alert = await readLotAlert(em, tenantId, lotNumber)
  if (!alert) return { kind: 'nothing', reason: 'lot alert not found' }
  if (!alert.workflowInstanceId) return { kind: 'nothing', reason: 'lot alert workflow has not started yet' }
  const taskRow = await queryFirst<Record<string, unknown>>(
    em,
    `select id, organization_id from user_tasks
      where tenant_id = ? and workflow_instance_id = ? and status in ('PENDING', 'IN_PROGRESS')
      order by created_at desc limit 1`,
    [tenantId, alert.workflowInstanceId],
  )
  const taskId = readStringColumn(taskRow, 'id')
  const organizationId = readStringColumn(taskRow, 'organization_id')
  if (!taskId || !organizationId) return { kind: 'nothing', reason: 'no pending QA decision task' }
  const userId = await findUserIdForRole(em, tenantId, NORDIS_ROLE_QUALITY_MANAGER)
  if (!userId) return { kind: 'nothing', reason: `no demo user with role ${NORDIS_ROLE_QUALITY_MANAGER}` }
  const taskHandler = container.resolve<TaskHandlerService>('taskHandler')
  await taskHandler.completeUserTask(em.fork(), container, {
    taskId,
    formData: { ...decisions },
    userId,
    scope: { tenantId, organizationId },
  })
  return { kind: 'task', taskId, decisions }
}
