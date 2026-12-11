import type { EntityManager } from '@mikro-orm/postgresql'
import type { AppContainer } from '@open-mercato/shared/lib/di/container'
import {
  AgentCorrection,
  AgentProposal,
  AgentRun,
  ProcessDefinition,
  ProcessInstance,
} from '@open-mercato/enterprise/modules/agent_orchestrator/data/entities'
import { NORDIS_DEMO_CURRENCY, NORDIS_PRIMARY_ORG_KEY } from './constants'
import { queryRows } from './db'
import {
  buildLeadProcessDefinitionInput,
  buildLeadWorkflowDefinition,
  buildSimulatedLeadCases,
  LEAD_AUTO_STAGE_RULE,
  LEAD_HISTORY_TRIGGER,
  LEAD_PROCESS_NAME,
  LEAD_WORKFLOW_ID,
  type SimulatedLeadCase,
} from './leadProcess'
import { ensureProcessDefinition, ensureWorkflowDefinition } from './seedProcess'
import type { SeedLogger, NordisTenantState } from './seedTenant'

const LEAD_CASE_COUNT = 300

type Scope = { tenantId: string; organizationId: string }

function persistLeadCase(em: EntityManager, scope: Scope, definition: ProcessDefinition, simulated: SimulatedLeadCase, adminUserId: string): void {
  const costMicros = simulated.runs.reduce((sum, run) => sum + run.costMicros, 0)
  const pending = simulated.proposal?.disposition === 'pending'
  const lastActivityAt = new Date(Math.max(
    simulated.openedAt.getTime(),
    ...simulated.runs.map((run) => run.createdAt.getTime() + run.latencyMs),
    simulated.proposal?.decidedAt?.getTime() ?? 0,
    simulated.completedAt?.getTime() ?? 0,
  ))
  em.persist(em.create(ProcessInstance, {
    id: simulated.processInstanceId,
    ...scope,
    workflowInstanceId: simulated.workflowInstanceId,
    processDefinitionId: definition.id,
    workflowId: definition.workflowId ?? null,
    triggeredBy: { kind: 'system', ref: LEAD_HISTORY_TRIGGER },
    idempotencyKey: simulated.idempotencyKey,
    subjectType: 'lead',
    subjectLabel: simulated.companyName,
    subjectValueMinor: simulated.valueMinor,
    subjectCurrency: NORDIS_DEMO_CURRENCY,
    subjectFacets: simulated.facets,
    status: simulated.status,
    currentStage: simulated.currentStage,
    milestonesReached: simulated.milestones.map((milestone) => ({ key: milestone.key, at: milestone.at.toISOString() })),
    agentIds: [...new Set(simulated.runs.map((run) => run.agentId))].sort(),
    costMicros,
    costMinor: Math.round(costMicros / 10_000),
    currency: 'USD',
    runCount: simulated.runs.length,
    pendingProposalCount: pending ? 1 : 0,
    waitingSince: pending ? simulated.proposal?.createdAt ?? null : null,
    failureReason: simulated.status === 'failed' ? 'Web research timed out after retries' : null,
    openedAt: simulated.openedAt,
    completedAt: simulated.completedAt,
    lastActivityAt,
    createdAt: simulated.openedAt,
    updatedAt: lastActivityAt,
  }))
  for (const run of simulated.runs) {
    em.persist(em.create(AgentRun, {
      id: run.id,
      ...scope,
      agentId: run.agentId,
      source: 'runtime',
      parentRunId: run.parentRunId,
      workflowInstanceId: simulated.workflowInstanceId,
      stepId: run.stepId,
      model: run.model,
      runtime: 'native',
      confidence: run.confidence,
      inputTokens: run.inputTokens,
      outputTokens: run.outputTokens,
      costMicros: run.costMicros,
      costMinor: Math.round(run.costMicros / 10_000),
      currency: 'USD',
      latencyMs: run.latencyMs,
      status: run.status,
      errorMessage: run.errorMessage,
      completedAt: new Date(run.createdAt.getTime() + run.latencyMs),
      input: { lead: simulated.companyName, history: true },
      output: run.status === 'ok' ? { history: true } : null,
      resultKind: run.resultKind,
      agentType: run.agentType,
      proposalId: simulated.proposal?.runId === run.id ? simulated.proposal.id : null,
      createdAt: run.createdAt,
      updatedAt: run.createdAt,
    }))
  }
  const proposal = simulated.proposal
  if (!proposal) return
  em.persist(em.create(AgentProposal, {
    id: proposal.id,
    ...scope,
    agentId: simulated.runs.find((run) => run.id === proposal.runId)?.agentId ?? '',
    runId: proposal.runId,
    workflowInstanceId: simulated.workflowInstanceId,
    stepId: 'propose',
    payload: { lead: simulated.companyName, action: 'set_stage', stage: proposal.stage, history: true },
    confidence: proposal.confidence,
    source: 'runtime',
    disposition: proposal.disposition,
    dispositionBy: proposal.decidedBy === 'rule' ? LEAD_AUTO_STAGE_RULE : proposal.decidedBy === 'user' ? adminUserId : null,
    dispositionReason: proposal.correction?.reason ?? null,
    createdAt: proposal.createdAt,
    updatedAt: proposal.decidedAt ?? proposal.createdAt,
  }))
  if (!proposal.correction) return
  em.persist(em.create(AgentCorrection, {
    ...scope,
    workflowInstanceId: simulated.workflowInstanceId,
    stepId: 'propose',
    agentRunId: proposal.runId,
    proposalId: proposal.id,
    correctedByUserId: adminUserId,
    action: proposal.correction.action,
    proposedValue: { stage: proposal.stage },
    correctedValue: proposal.correction.action === 'edit' ? { stage: proposal.stage === 'qualified' ? 'nurture' : 'qualified', edited: true } : null,
    reason: proposal.correction.reason,
    createdAt: proposal.decidedAt ?? proposal.createdAt,
  }))
}

export async function seedNordisLeadProcess(params: {
  em: EntityManager
  container: AppContainer
  tenant: NordisTenantState
  log: SeedLogger
  now?: Date
}): Promise<number> {
  const now = params.now ?? new Date()
  const organizationId = params.tenant.orgIds[NORDIS_PRIMARY_ORG_KEY]
  const em = params.em.fork()
  const scope = { tenantId: params.tenant.tenantId, organizationId }
  await ensureWorkflowDefinition(params.container, em, params.tenant, organizationId, {
    workflowId: LEAD_WORKFLOW_ID,
    name: LEAD_PROCESS_NAME,
    definition: buildLeadWorkflowDefinition(),
    grantedFeatures: [],
  })
  await ensureProcessDefinition(em, params.tenant, organizationId, LEAD_WORKFLOW_ID, buildLeadProcessDefinitionInput())
  const definition = await em.findOne(ProcessDefinition, { ...scope, workflowId: LEAD_WORKFLOW_ID, deletedAt: null })
  if (!definition) throw new Error('[internal] Lead qualification process definition was not created')
  const existing = await queryRows<{ idempotency_key: string }>(
    em,
    'select idempotency_key from process_instances where tenant_id = ? and organization_id = ? and idempotency_key like ?',
    [scope.tenantId, organizationId, `${LEAD_HISTORY_TRIGGER}:${NORDIS_PRIMARY_ORG_KEY}:%`],
  )
  const known = new Set(existing.map((row) => row.idempotency_key))
  const cases = buildSimulatedLeadCases({ orgKey: NORDIS_PRIMARY_ORG_KEY, count: LEAD_CASE_COUNT, now })
  const fresh = cases.filter((simulated) => !known.has(simulated.idempotencyKey))
  for (const simulated of fresh) persistLeadCase(em, scope, definition, simulated, params.tenant.adminUserId)
  await em.flush()
  params.log(`Lead qualification process: ${fresh.length} historical leads created`)
  return fresh.length
}
