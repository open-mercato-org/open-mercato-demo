import type { EntityManager } from '@mikro-orm/postgresql'
import {
  AgentCorrection,
  AgentProposal,
  AgentRun,
  ProcessDefinition,
  ProcessInstance,
} from '@open-mercato/enterprise/modules/agent_orchestrator/data/entities'
import { SELENA_ORGS, selenaClaimWorkflowId, type SelenaOrgKey } from './constants'
import {
  buildSimulatedClaimCases,
  SELENA_AUTO_REPLY_RULE,
  SELENA_KPI_HISTORY_MODEL,
  SELENA_KPI_HISTORY_TRIGGER,
  type SimulatedClaimCase,
} from './processHistory'
import { queryRows } from './db'
import type { SeedLogger } from './seedTenant'

const CASES_PER_ORG: Record<SelenaOrgKey, number> = { pl: 64, iberia: 28, ro: 20 }
const CLAIM_PREFIX: Record<SelenaOrgKey, string> = { pl: 'WTY-PL', iberia: 'WTY-ES', ro: 'WTY-RO' }

type Scope = { tenantId: string; organizationId: string }

function persistCase(em: EntityManager, scope: Scope, definition: ProcessDefinition, simulated: SimulatedClaimCase, adminUserId: string): void {
  const costMicros = simulated.runs.reduce((sum, run) => sum + run.costMicros, 0)
  const lastActivityAt = new Date(Math.max(
    simulated.openedAt.getTime(),
    ...simulated.runs.map((run) => run.createdAt.getTime()),
    simulated.proposal?.decidedAt?.getTime() ?? 0,
    simulated.completedAt?.getTime() ?? 0,
  ))
  const pending = simulated.proposal?.disposition === 'pending'
  em.persist(em.create(ProcessInstance, {
    id: simulated.processInstanceId,
    ...scope,
    workflowInstanceId: simulated.workflowInstanceId,
    processDefinitionId: definition.id,
    workflowId: definition.workflowId ?? null,
    triggeredBy: { kind: 'system', ref: SELENA_KPI_HISTORY_TRIGGER },
    idempotencyKey: simulated.idempotencyKey,
    subjectType: 'warranty_claim',
    subjectLabel: simulated.claimNumber,
    subjectValueMinor: simulated.valueMinor,
    subjectCurrency: simulated.currency,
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
    failureReason: simulated.status === 'failed' ? 'Agent step failed after retries' : null,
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
      workflowInstanceId: simulated.workflowInstanceId,
      stepId: run.stepId,
      model: SELENA_KPI_HISTORY_MODEL,
      runtime: 'native',
      confidence: run.confidence,
      inputTokens: run.inputTokens,
      outputTokens: run.outputTokens,
      costMicros: run.costMicros,
      costMinor: Math.round(run.costMicros / 10_000),
      currency: 'USD',
      latencyMs: run.latencyMs,
      status: 'ok',
      completedAt: new Date(run.createdAt.getTime() + run.latencyMs),
      input: { claimNumber: simulated.claimNumber, history: true },
      output: { history: true },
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
    stepId: 'communicate',
    payload: { claimNumber: simulated.claimNumber, history: true },
    confidence: proposal.confidence,
    source: 'runtime',
    disposition: proposal.disposition,
    dispositionBy: proposal.decidedBy === 'rule' ? SELENA_AUTO_REPLY_RULE : proposal.decidedBy === 'user' ? adminUserId : null,
    dispositionReason: proposal.correction?.reason ?? null,
    createdAt: proposal.createdAt,
    updatedAt: proposal.decidedAt ?? proposal.createdAt,
  }))
  if (!proposal.correction) return
  em.persist(em.create(AgentCorrection, {
    ...scope,
    workflowInstanceId: simulated.workflowInstanceId,
    stepId: 'communicate',
    agentRunId: proposal.runId,
    proposalId: proposal.id,
    correctedByUserId: adminUserId,
    action: proposal.correction.action,
    proposedValue: { claimNumber: simulated.claimNumber },
    correctedValue: proposal.correction.action === 'edit' ? { claimNumber: simulated.claimNumber, edited: true } : null,
    reason: proposal.correction.reason,
    createdAt: proposal.decidedAt ?? proposal.createdAt,
  }))
}

export async function seedSelenaProcessKpiHistory(params: {
  em: EntityManager
  tenantId: string
  orgIds: Partial<Record<SelenaOrgKey, string>>
  adminUserId: string
  log: SeedLogger
  now?: Date
}): Promise<number> {
  const now = params.now ?? new Date()
  let created = 0
  for (const org of SELENA_ORGS) {
    const organizationId = params.orgIds[org.key]
    if (!organizationId) continue
    const em = params.em.fork()
    const scope = { tenantId: params.tenantId, organizationId }
    const definition = await em.findOne(ProcessDefinition, { ...scope, workflowId: selenaClaimWorkflowId(org.key), deletedAt: null })
    if (!definition) continue
    const existing = await queryRows<{ idempotency_key: string }>(
      em,
      'select idempotency_key from process_instances where tenant_id = ? and organization_id = ? and idempotency_key like ?',
      [params.tenantId, organizationId, `${SELENA_KPI_HISTORY_TRIGGER}:${org.key}:%`],
    )
    const known = new Set(existing.map((row) => row.idempotency_key))
    const cases = buildSimulatedClaimCases({ orgKey: org.key, count: CASES_PER_ORG[org.key], now, claimPrefix: CLAIM_PREFIX[org.key] })
    const fresh = cases.filter((simulated) => !known.has(simulated.idempotencyKey))
    for (const simulated of fresh) persistCase(em, scope, definition, simulated, params.adminUserId)
    await em.flush()
    created += fresh.length
  }
  params.log(`Process KPI history: ${created} cases created`)
  return created
}
