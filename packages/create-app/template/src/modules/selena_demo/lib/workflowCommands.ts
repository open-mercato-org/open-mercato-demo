import type { EntityManager } from '@mikro-orm/postgresql'
import type { AwilixContainer } from 'awilix'
import type { CommandBus, CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import {
  SELENA_CUSTOMER_REPLY_ACTION,
  claimEvidenceSchema,
  customerReplyRecordInputSchema,
  type ClaimEvidence,
  type ClaimDispositionProposal,
  type CustomerReplyProposal,
  type GatePrepareResult,
  type GateSummary,
  type SelenaGateRuleId,
  type SelenaProposedStatus,
} from '../data/validators'
import { SELENA_REJECTION_REASON_APPLICATION_ERROR } from './constants'
import { sendCustomerReplyEmail } from './replyEmail'
import { queryFirst, queryRows, readStringColumn } from './db'
import { SELENA_INTEGRITY_RULES } from './gate/integrityCheckers'
import { assessTemperature, evaluateGate, SELENA_ACTIVE_GATE_RULES, type TemperatureAssessment } from './gate/rules'

export const SELENA_DECIDER_AGENT_ID = 'selena_demo.claim_decider'
export const SELENA_RESEARCHER_AGENT_ID = 'selena_demo.claim_researcher'
export const SELENA_COMMUNICATOR_AGENT_ID = 'selena_demo.claim_communicator'

export const SELENA_MAX_DECIDER_ATTEMPTS = 2

export type SelenaCommandScope = { tenantId: string; organizationId: string }

export function resolveCommandScope(ctx: CommandRuntimeContext): SelenaCommandScope {
  const tenantId = ctx.auth?.tenantId ?? ctx.organizationScope?.tenantId ?? null
  const organizationId = ctx.selectedOrganizationId ?? ctx.auth?.orgId ?? null
  if (!tenantId || !organizationId) throw new Error('[internal] Selena demo commands need a tenant and organization scope')
  return { tenantId, organizationId }
}

export async function runNestedCommand<TResult>(
  ctx: CommandRuntimeContext,
  commandId: string,
  input: Record<string, unknown>,
): Promise<TResult> {
  const commandBus = ctx.container.resolve<CommandBus>('commandBus')
  const { result } = await commandBus.execute<Record<string, unknown>, TResult>(commandId, { input, ctx })
  return result
}

export type ClaimStatusRow = { status: string | null; customerId: string | null }

export async function readClaimStatus(em: EntityManager, scope: SelenaCommandScope, claimId: string): Promise<ClaimStatusRow | null> {
  const row = await queryFirst<Record<string, unknown>>(
    em,
    'select status, customer_id from warranty_claims where id = ? and tenant_id = ? and organization_id = ? and deleted_at is null',
    [claimId, scope.tenantId, scope.organizationId],
  )
  if (!row) return null
  return { status: readStringColumn(row, 'status'), customerId: readStringColumn(row, 'customer_id') }
}

export type ClaimProcessSubject = {
  subjectType: 'warranty_claim'
  subjectId: string
  subjectLabel: string | null
  valueMinor: number | null
  currency: string | null
  facets: Record<string, string>
}

function toIsoString(value: unknown): string | null {
  if (value == null) return null
  const parsed = value instanceof Date ? value : new Date(String(value))
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString()
}

export async function readClaimProcessSubject(em: EntityManager, scope: SelenaCommandScope, claimId: string): Promise<ClaimProcessSubject | null> {
  const row = await queryFirst<Record<string, unknown>>(
    em,
    `select claim_number, claim_type, channel, priority, reason_code, currency_code, total_claimed_amount, sla_due_at
       from warranty_claims where id = ? and tenant_id = ? and organization_id = ? and deleted_at is null`,
    [claimId, scope.tenantId, scope.organizationId],
  )
  if (!row) return null
  const amount = row.total_claimed_amount == null ? null : Number(row.total_claimed_amount)
  const facets: Record<string, string> = {}
  for (const [facet, column] of [['claimType', 'claim_type'], ['channel', 'channel'], ['priority', 'priority'], ['reasonCode', 'reason_code']] as const) {
    const value = readStringColumn(row, column)
    if (value) facets[facet] = value
  }
  const slaDueAt = toIsoString(row.sla_due_at)
  if (slaDueAt) facets.slaDueAt = slaDueAt
  return {
    subjectType: 'warranty_claim',
    subjectId: claimId,
    subjectLabel: readStringColumn(row, 'claim_number'),
    valueMinor: amount != null && Number.isFinite(amount) ? Math.round(amount * 100) : null,
    currency: readStringColumn(row, 'currency_code'),
    facets,
  }
}

export async function ensureClaimInReview(
  ctx: CommandRuntimeContext,
  em: EntityManager,
  scope: SelenaCommandScope,
  claimId: string,
): Promise<string> {
  const claim = await readClaimStatus(em, scope, claimId)
  if (!claim) throw new Error('[internal] Selena demo claim not found in scope')
  if (claim.status === 'submitted' || claim.status === 'info_requested') {
    await runNestedCommand(ctx, 'warranty_claims.claim.transition', { id: claimId, toStatus: 'in_review' })
    return 'in_review'
  }
  return claim.status ?? 'unknown'
}

export type DispositionPlan =
  | { kind: 'transition'; toStatus: 'approved' | 'rejected' | 'info_requested'; rejectionReasonCode: string | null }
  | { kind: 'comment'; bodyKey: string; fallback: string }

export function planDisposition(proposedStatus: SelenaProposedStatus): DispositionPlan {
  switch (proposedStatus) {
    case 'rejected_application_error':
      return { kind: 'transition', toStatus: 'rejected', rejectionReasonCode: SELENA_REJECTION_REASON_APPLICATION_ERROR }
    case 'accepted':
      return { kind: 'transition', toStatus: 'approved', rejectionReasonCode: null }
    case 'need_more_info':
      return { kind: 'transition', toStatus: 'info_requested', rejectionReasonCode: null }
    case 'lab_test_required':
      return {
        kind: 'comment',
        bodyKey: 'selena_demo.workflow.comments.labTestRequired',
        fallback: 'Lab test required. The claim stays in review until the lab result is in.',
      }
  }
}

export async function denyPendingLines(
  ctx: CommandRuntimeContext,
  em: EntityManager,
  scope: SelenaCommandScope,
  claimId: string,
): Promise<number> {
  const rows = await queryRows<Record<string, unknown>>(
    em,
    `select id from warranty_claim_lines
      where claim_id = ? and tenant_id = ? and organization_id = ? and line_status = 'pending' and deleted_at is null`,
    [claimId, scope.tenantId, scope.organizationId],
  )
  for (const row of rows) {
    await runNestedCommand(ctx, 'warranty_claims.claim_line.update', {
      id: String(row.id),
      claimId,
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      lineStatus: 'rejected',
      disposition: 'deny',
      qtyApproved: 0,
    })
  }
  return rows.length
}

export async function applyDisposition(
  ctx: CommandRuntimeContext,
  em: EntityManager,
  scope: SelenaCommandScope,
  claimId: string,
  proposedStatus: SelenaProposedStatus,
  note: string | null,
  translate: (key: string, fallback: string) => string,
): Promise<{ claimId: string; proposedStatus: SelenaProposedStatus; status: string }> {
  await ensureClaimInReview(ctx, em, scope, claimId)
  const plan = planDisposition(proposedStatus)
  if (plan.kind === 'comment') {
    const body = translate(plan.bodyKey, plan.fallback)
    await runNestedCommand(ctx, 'warranty_claims.claim.comment', { claimId, body: note ? `${body}\n\n${note}` : body, visibility: 'internal' })
    return { claimId, proposedStatus, status: 'in_review' }
  }
  if (plan.toStatus === 'rejected') await denyPendingLines(ctx, em, scope, claimId)
  await runNestedCommand(ctx, 'warranty_claims.claim.transition', {
    id: claimId,
    toStatus: plan.toStatus,
    ...(plan.rejectionReasonCode ? { rejectionReasonCode: plan.rejectionReasonCode } : {}),
  })
  if (note) await runNestedCommand(ctx, 'warranty_claims.claim.comment', { claimId, body: note, visibility: 'internal' })
  return { claimId, proposedStatus, status: plan.toStatus }
}

export function buildPrepareResult(params: {
  customerSegment: 'standard' | 'strategic' | null
  forceWrongProposal: boolean
  lotAlertActive?: boolean
  evidence?: unknown
}): GatePrepareResult {
  const evidence = claimEvidenceSchema.safeParse(params.evidence)
  return {
    customerSegment: params.customerSegment,
    lotAlertActive: params.lotAlertActive ?? false,
    forceWrongProposal: params.forceWrongProposal,
    gateFeedback: null,
    attempt: 0,
    blockRoute: null,
    temperatureAssessment: assessTemperature(evidence.success ? evidence.data : null),
  }
}

export function gateRuleIdForIntegrityRule(integrityRuleId: string): SelenaGateRuleId | null {
  return SELENA_INTEGRITY_RULES.find((rule) => rule.integrityRuleId === integrityRuleId)?.gateRuleId ?? null
}

export function buildBlockResult(params: {
  blockedIntegrityRuleIds: readonly string[]
  previousAttempt: number
  customerSegment: 'standard' | 'strategic' | null
  lotAlertActive: boolean
  temperatureAssessment?: TemperatureAssessment
}): GatePrepareResult {
  const attempt = params.previousAttempt + 1
  const ruleIds = Array.from(
    new Set(params.blockedIntegrityRuleIds.map(gateRuleIdForIntegrityRule).filter((id): id is SelenaGateRuleId => id !== null)),
  )
  return {
    customerSegment: params.customerSegment,
    lotAlertActive: params.lotAlertActive,
    forceWrongProposal: false,
    gateFeedback: { ruleIds, attempt },
    attempt,
    blockRoute: attempt >= SELENA_MAX_DECIDER_ATTEMPTS ? 'manual' : 'retry',
    temperatureAssessment: params.temperatureAssessment ?? 'unknown',
  }
}

export async function findBlockedIntegrityRuleIds(
  em: EntityManager,
  scope: SelenaCommandScope,
  workflowInstanceId: string,
): Promise<string[]> {
  const rows = await queryRows<Record<string, unknown>>(
    em,
    `select gc.agent_run_id, gc.evidence ->> 'ruleId' as rule_id
       from agent_guardrail_checks gc
       join agent_runs r on r.id = gc.agent_run_id
      where r.workflow_instance_id = ? and r.tenant_id = ? and r.organization_id = ? and r.agent_id = ?
        and gc.result = 'block'
      order by gc.created_at desc
      limit 50`,
    [workflowInstanceId, scope.tenantId, scope.organizationId, SELENA_DECIDER_AGENT_ID],
  )
  const latestRunId = rows.length > 0 ? readStringColumn(rows[0], 'agent_run_id') : null
  return rows
    .filter((row) => readStringColumn(row, 'agent_run_id') === latestRunId)
    .map((row) => readStringColumn(row, 'rule_id'))
    .filter((ruleId): ruleId is string => !!ruleId)
}

export function evaluateGateForWorkflow(params: {
  evidence: ClaimEvidence
  decision: ClaimDispositionProposal
  customerSegment: 'standard' | 'strategic' | null
  lotAlertActive: boolean
  autoExecute: boolean
}): GateSummary {
  return evaluateGate(
    {
      evidence: params.evidence,
      proposal: params.decision,
      customerSegment: params.customerSegment,
      goodwillDiscountPct: null,
      lotAlertActive: params.lotAlertActive,
    },
    { autoExecute: params.autoExecute },
    SELENA_ACTIVE_GATE_RULES,
  )
}

function readActionReplies(actions: unknown, claimId: string): CustomerReplyProposal | null {
  if (!Array.isArray(actions)) return null
  for (const action of actions) {
    if (!action || typeof action !== 'object') continue
    const record = action as { type?: unknown; payload?: unknown }
    if (record.type !== SELENA_CUSTOMER_REPLY_ACTION) continue
    const parsed = customerReplyRecordInputSchema.safeParse(record.payload)
    if (parsed.success && parsed.data.claimId === claimId) return parsed.data.reply
  }
  return null
}

export function extractReplyFromProposalPayload(payload: unknown, claimId: string): CustomerReplyProposal | null {
  if (!payload || typeof payload !== 'object') return null
  const record = payload as { options?: unknown; actions?: unknown; proposal?: { actions?: unknown } }
  if (Array.isArray(record.options)) {
    for (const option of record.options) {
      if (!option || typeof option !== 'object') continue
      const found = readActionReplies((option as { actions?: unknown }).actions, claimId)
      if (found) return found
    }
  }
  return readActionReplies(record.actions, claimId) ?? readActionReplies(record.proposal?.actions, claimId)
}

export function buildCustomerReplyComment(reply: CustomerReplyProposal): string {
  return [`${reply.subject}`, '', reply.body].join('\n')
}

export function buildPolishTranslationComment(reply: CustomerReplyProposal): string {
  return [`[PL] ${reply.translationPl.subject}`, '', reply.translationPl.body].join('\n')
}

export type SelenaNotifier = (params: {
  container: AwilixContainer
  scope: SelenaCommandScope
  claimId: string
  language: string
}) => Promise<void>

export async function recordCustomerReply(
  ctx: CommandRuntimeContext,
  claimId: string,
  reply: CustomerReplyProposal,
  scope: SelenaCommandScope,
  notify: SelenaNotifier,
): Promise<{ claimId: string; recorded: true; language: string }> {
  await runNestedCommand(ctx, 'warranty_claims.claim.comment', { claimId, body: buildCustomerReplyComment(reply), visibility: 'customer' })
  await runNestedCommand(ctx, 'warranty_claims.claim.comment', { claimId, body: buildPolishTranslationComment(reply), visibility: 'internal' })
  await sendCustomerReplyEmail(ctx, scope, claimId, reply)
  await notify({ container: ctx.container, scope, claimId, language: reply.language })
  return { claimId, recorded: true, language: reply.language }
}
