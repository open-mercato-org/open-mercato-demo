import type { EntityManager } from '@mikro-orm/postgresql'
import { findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { AgentProposal } from '@open-mercato/enterprise/modules/agent_orchestrator/data/entities'
import {
  claimDispositionProposalSchema,
  claimEvidenceSchema,
  customerReplyProposalSchema,
  gateFeedbackSchema,
  gateSummarySchema,
  selenaFixtureIdSchema,
  type ClaimDispositionProposal,
  type ClaimEvidence,
  type CustomerReplyProposal,
  type GateSummary,
} from '../data/validators'
import { loadSelenaClaim, type SelenaDataScope } from './claimData'
import { SELENA_CLAIM_MILESTONES } from './claimHandlingWorkflow'
import { SELENA_CLAIM_WORKFLOW_IDS } from './constants'
import { queryFirst, readStringColumn } from './db'
import { getSelenaClaimFixture } from './fixtures'
import { extractReplyFromProposalPayload, SELENA_COMMUNICATOR_AGENT_ID } from './workflowCommands'

export type ClaimInsightMilestone = { key: string; label: string; order: number; reached: boolean; reachedAt: string | null }

export type ClaimInsight = {
  claimId: string
  claimNumber: string | null
  claimStatus: string
  email: { subject: string | null; body: string; language: string | null } | null
  translationPl: { subject: string; body: string } | null
  workflow: { instanceId: string; status: string; currentStepId: string | null } | null
  processInstanceId: string | null
  milestones: ClaimInsightMilestone[]
  evidence: ClaimEvidence | null
  decision: ClaimDispositionProposal | null
  gate: GateSummary | null
  gateFeedback: { ruleIds: string[]; attempt: number } | null
  reply: CustomerReplyProposal | null
  replyStatus: 'pending' | 'approved' | 'rejected' | null
  replyProposalId: string | null
  openTask: ClaimOpenTask | null
}

export type ClaimOpenTask = { id: string; stepId: string | null; taskName: string; status: string }

type MilestoneReached = { key: string; reachedAt: string | null }

function readObject(value: unknown): Record<string, unknown> | null {
  if (!value) return null
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value)
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null
    } catch {
      return null
    }
  }
  return typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

function readArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value)
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }
  return []
}

function readNested(source: Record<string, unknown> | null, path: string[]): unknown {
  let current: unknown = source
  for (const key of path) {
    if (!current || typeof current !== 'object') return undefined
    current = (current as Record<string, unknown>)[key]
  }
  return current
}

export function parseMilestonesReached(value: unknown): MilestoneReached[] {
  return readArray(value)
    .map((entry) => readObject(entry))
    .filter((entry): entry is Record<string, unknown> => entry !== null)
    .map((entry) => {
      const key = typeof entry.key === 'string' ? entry.key : typeof entry.milestone === 'string' ? entry.milestone : null
      const reachedAt = typeof entry.reachedAt === 'string' ? entry.reachedAt : typeof entry.at === 'string' ? entry.at : null
      return key ? { key, reachedAt } : null
    })
    .filter((entry): entry is MilestoneReached => entry !== null)
}

export function buildMilestoneView(reached: readonly MilestoneReached[]): ClaimInsightMilestone[] {
  return SELENA_CLAIM_MILESTONES.map((milestone) => {
    const hit = reached.find((entry) => entry.key === milestone.key)
    return { ...milestone, reached: !!hit, reachedAt: hit?.reachedAt ?? null }
  })
}

export function readWorkflowInsight(context: Record<string, unknown> | null): Pick<ClaimInsight, 'evidence' | 'decision' | 'gate' | 'gateFeedback'> {
  const evidence = claimEvidenceSchema.safeParse(context?.evidence)
  const decision = claimDispositionProposalSchema.safeParse(context?.decision)
  const gate = gateSummarySchema.safeParse(readNested(context, ['gate', 'result']))
  const feedback = gateFeedbackSchema.safeParse(readNested(context, ['prep', 'result', 'gateFeedback']))
  return {
    evidence: evidence.success ? evidence.data : null,
    decision: decision.success ? decision.data : null,
    gate: gate.success ? gate.data : null,
    gateFeedback: feedback.success ? feedback.data : null,
  }
}

function readFixtureEmail(externalRef: string | null): Pick<ClaimInsight, 'email' | 'translationPl'> | null {
  const fixtureId = selenaFixtureIdSchema.safeParse(externalRef)
  if (!fixtureId.success) return null
  const fixture = getSelenaClaimFixture(fixtureId.data)
  return {
    email: { subject: fixture.subject, body: fixture.body, language: fixture.language },
    translationPl: fixture.translationPl ?? null,
  }
}

async function loadCommunicatorReply(
  em: EntityManager,
  scope: SelenaDataScope,
  workflowInstanceId: string,
  claimId: string,
): Promise<{ reply: CustomerReplyProposal | null; status: ClaimInsight['replyStatus']; proposalId: string | null }> {
  const proposals = await findWithDecryption(
    em,
    AgentProposal,
    { tenantId: scope.tenantId, organizationId: scope.organizationId, workflowInstanceId, agentId: SELENA_COMMUNICATOR_AGENT_ID },
    { orderBy: { createdAt: 'desc' }, limit: 1 },
    scope,
  )
  const proposal = proposals[0]
  if (!proposal) return { reply: null, status: null, proposalId: null }
  const reply = extractReplyFromProposalPayload(proposal.payload, claimId)
  const parsed = customerReplyProposalSchema.safeParse(reply)
  const status = proposal.disposition === 'pending' ? 'pending' : proposal.disposition === 'rejected' ? 'rejected' : 'approved'
  return { reply: parsed.success ? parsed.data : null, status, proposalId: status === 'pending' ? proposal.id : null }
}

async function loadOpenTask(em: EntityManager, scope: SelenaDataScope, workflowInstanceId: string): Promise<ClaimOpenTask | null> {
  const row = await queryFirst<Record<string, unknown>>(
    em,
    `select t.id, t.task_name, t.status, si.step_id from user_tasks t
       left join step_instances si on si.id = t.step_instance_id
      where t.tenant_id = ? and t.organization_id = ? and t.workflow_instance_id = ? and t.status in ('PENDING', 'IN_PROGRESS', 'ESCALATED')
      order by t.created_at desc limit 1`,
    [scope.tenantId, scope.organizationId, workflowInstanceId],
  )
  const id = readStringColumn(row, 'id')
  if (!id) return null
  return {
    id,
    stepId: readStringColumn(row, 'step_id'),
    taskName: readStringColumn(row, 'task_name') ?? '',
    status: readStringColumn(row, 'status') ?? 'PENDING',
  }
}

export async function loadClaimInsight(em: EntityManager, scope: SelenaDataScope, claimId: string): Promise<ClaimInsight | null> {
  const claim = await loadSelenaClaim(em, scope, claimId)
  if (!claim.found) return null
  const externalRow = await queryFirst<Record<string, unknown>>(
    em,
    'select external_ref from warranty_claims where id = ? and tenant_id = ? and organization_id = ?',
    [claimId, scope.tenantId, scope.organizationId],
  )
  const fixtureEmail = readFixtureEmail(readStringColumn(externalRow, 'external_ref'))
  const workflowRow = await queryFirst<Record<string, unknown>>(
    em,
    `select id, status, current_step_id, context from workflow_instances
      where tenant_id = ? and organization_id = ? and workflow_id in (${SELENA_CLAIM_WORKFLOW_IDS.map(() => '?').join(', ')}) and context ->> 'claimId' = ? and deleted_at is null
      order by created_at desc limit 1`,
    [scope.tenantId, scope.organizationId, ...SELENA_CLAIM_WORKFLOW_IDS, claimId],
  )
  const instanceId = readStringColumn(workflowRow, 'id')
  const context = readObject(workflowRow?.context)
  const processRow = instanceId
    ? await queryFirst<Record<string, unknown>>(
        em,
        'select id, milestones_reached from process_instances where tenant_id = ? and organization_id = ? and workflow_instance_id = ? and deleted_at is null limit 1',
        [scope.tenantId, scope.organizationId, instanceId],
      )
    : null
  const communicator = instanceId
    ? await loadCommunicatorReply(em, scope, instanceId, claimId)
    : { reply: null, status: null, proposalId: null }
  const openTask = instanceId ? await loadOpenTask(em, scope, instanceId) : null
  return {
    claimId,
    claimNumber: claim.claimNumber,
    claimStatus: claim.status,
    email: fixtureEmail?.email ?? (claim.email ? { subject: null, body: claim.email, language: null } : null),
    translationPl: fixtureEmail?.translationPl ?? null,
    workflow: instanceId
      ? { instanceId, status: readStringColumn(workflowRow, 'status') ?? 'UNKNOWN', currentStepId: readStringColumn(workflowRow, 'current_step_id') }
      : null,
    processInstanceId: readStringColumn(processRow, 'id'),
    milestones: buildMilestoneView(parseMilestonesReached(processRow?.milestones_reached)),
    ...readWorkflowInsight(context),
    reply: communicator.reply,
    replyStatus: communicator.status,
    replyProposalId: communicator.proposalId,
    openTask,
  }
}
