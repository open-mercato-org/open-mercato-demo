import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import { BizdevPipelineRun, type PipelineMatchReason, type PipelineRunDetails } from '../data/entities'
import { emitBizdevAgentsEvent } from '../events'
import { TEXT_LIMITS, type PipelineStatus, type PipelineSubjectKind, type ProcessKey } from '../data/constants'

export type PipelineScope = { tenantId: string; organizationId: string }

export type PipelineSubject = { kind: PipelineSubjectKind; id: string }

export type PipelineUpdate = {
  process: ProcessKey
  step: string
  status: PipelineStatus
  customerCompanyId?: string | null
  customerPersonId?: string | null
  prospectId?: string | null
  strategyId?: string | null
  processInstanceId?: string | null
  workflowInstanceId?: string | null
  agentRunId?: string | null
  agentId?: string | null
  onBehalfOfUserId?: string | null
  matchReason?: PipelineMatchReason | null
  errorMessage?: string | null
  details?: PipelineRunDetails | null
  lastDraftBand?: string | null
  lastDraftNextAction?: string | null
}

export type PipelineRunState = {
  lastProcess: ProcessKey | null
  lastStep: string | null
  status: PipelineStatus | null
  startedAt: Date | null
  finishedAt: Date | null
  errorMessage: string | null
  matchReason: PipelineMatchReason | null
  lastDraftBand: string | null
  lastDraftNextAction: string | null
}

const ACTIVE_STATUSES: readonly PipelineStatus[] = ['queued', 'running']

export function isActiveStatus(status: PipelineStatus | null | undefined): boolean {
  return !!status && ACTIVE_STATUSES.includes(status)
}

function truncate(value: string | null | undefined, max: number): string | null {
  if (value === null || value === undefined) return null
  const text = String(value)
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

export function computeNextState(current: PipelineRunState | null, update: PipelineUpdate, now: Date = new Date()): PipelineRunState {
  const previousActive = current ? isActiveStatus(current.status) && current.lastProcess === update.process : false
  const nextActive = isActiveStatus(update.status)
  const failed = update.status === 'failed' || update.status === 'draft_failed'
  return {
    lastProcess: update.process,
    lastStep: update.step,
    status: update.status,
    startedAt: nextActive ? (previousActive && current?.startedAt ? current.startedAt : now) : current?.startedAt ?? now,
    finishedAt: nextActive ? null : now,
    errorMessage: failed ? truncate(update.errorMessage ?? current?.errorMessage ?? null, TEXT_LIMITS.errorMessage) : null,
    matchReason: update.matchReason !== undefined ? update.matchReason : current?.matchReason ?? null,
    lastDraftBand: update.lastDraftBand !== undefined ? update.lastDraftBand : current?.lastDraftBand ?? null,
    lastDraftNextAction: update.lastDraftNextAction !== undefined ? update.lastDraftNextAction : current?.lastDraftNextAction ?? null,
  }
}

function stateOf(row: BizdevPipelineRun | null): PipelineRunState | null {
  if (!row) return null
  return {
    lastProcess: row.lastProcess,
    lastStep: row.lastStep,
    status: row.status,
    startedAt: row.startedAt ?? null,
    finishedAt: row.finishedAt ?? null,
    errorMessage: row.errorMessage ?? null,
    matchReason: row.matchReason ?? null,
    lastDraftBand: row.lastDraftBand ?? null,
    lastDraftNextAction: row.lastDraftNextAction ?? null,
  }
}

export async function findPipelineRun(
  em: EntityManager,
  scope: PipelineScope,
  subject: PipelineSubject,
): Promise<BizdevPipelineRun | null> {
  return em.findOne(BizdevPipelineRun, {
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    subjectKind: subject.kind,
    subjectId: subject.id,
    deletedAt: null,
  } as FilterQuery<BizdevPipelineRun>)
}

const OPTIONAL_LINK_FIELDS = [
  'customerCompanyId',
  'customerPersonId',
  'prospectId',
  'strategyId',
  'processInstanceId',
  'workflowInstanceId',
  'agentRunId',
  'agentId',
  'onBehalfOfUserId',
  'details',
] as const

export async function recordPipelineUpdate(
  em: EntityManager,
  scope: PipelineScope,
  subject: PipelineSubject,
  update: PipelineUpdate,
  now: Date = new Date(),
): Promise<BizdevPipelineRun> {
  const existing = await findPipelineRun(em, scope, subject)
  const next = computeNextState(stateOf(existing), update, now)
  const row =
    existing ??
    em.create(BizdevPipelineRun, {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      subjectKind: subject.kind,
      subjectId: subject.id,
      lastProcess: update.process,
      lastStep: update.step,
      status: update.status,
    })
  row.lastProcess = update.process
  row.lastStep = next.lastStep ?? update.step
  row.status = update.status
  row.startedAt = next.startedAt
  row.finishedAt = next.finishedAt
  row.errorMessage = next.errorMessage
  row.matchReason = next.matchReason
  row.lastDraftBand = next.lastDraftBand
  row.lastDraftNextAction = next.lastDraftNextAction
  for (const field of OPTIONAL_LINK_FIELDS) {
    const value = update[field]
    if (value !== undefined) (row as unknown as Record<string, unknown>)[field] = value
  }
  row.updatedAt = now
  em.persist(row)
  await em.flush()
  try {
    await emitBizdevAgentsEvent(
      'bizdev_agents.pipeline.updated',
      {
        id: row.id,
        subjectKind: row.subjectKind,
        subjectId: row.subjectId,
        process: row.lastProcess,
        step: row.lastStep,
        status: row.status,
        prospectId: row.prospectId ?? null,
        companyId: row.customerCompanyId ?? null,
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
      },
      { tenantId: scope.tenantId, organizationId: scope.organizationId },
    )
  } catch {
    return row
  }
  return row
}

export type SerializedPipelineRun = {
  id: string
  subjectKind: PipelineSubjectKind
  subjectId: string
  customerCompanyId: string | null
  customerPersonId: string | null
  prospectId: string | null
  strategyId: string | null
  lastProcess: ProcessKey
  lastStep: string
  status: PipelineStatus
  processInstanceId: string | null
  workflowInstanceId: string | null
  agentRunId: string | null
  agentId: string | null
  onBehalfOfUserId: string | null
  matchReason: PipelineMatchReason | null
  errorMessage: string | null
  details: PipelineRunDetails | null
  startedAt: string | null
  finishedAt: string | null
  updatedAt: string | null
}

function iso(value: Date | null | undefined): string | null {
  return value ? new Date(value).toISOString() : null
}

export function serializePipelineRun(row: BizdevPipelineRun): SerializedPipelineRun {
  return {
    id: row.id,
    subjectKind: row.subjectKind,
    subjectId: row.subjectId,
    customerCompanyId: row.customerCompanyId ?? null,
    customerPersonId: row.customerPersonId ?? null,
    prospectId: row.prospectId ?? null,
    strategyId: row.strategyId ?? null,
    lastProcess: row.lastProcess,
    lastStep: row.lastStep,
    status: row.status,
    processInstanceId: row.processInstanceId ?? null,
    workflowInstanceId: row.workflowInstanceId ?? null,
    agentRunId: row.agentRunId ?? null,
    agentId: row.agentId ?? null,
    onBehalfOfUserId: row.onBehalfOfUserId ?? null,
    matchReason: row.matchReason ?? null,
    errorMessage: row.errorMessage ?? null,
    details: row.details ?? null,
    startedAt: iso(row.startedAt),
    finishedAt: iso(row.finishedAt),
    updatedAt: iso(row.updatedAt),
  }
}

export async function listPipelineRuns(
  em: EntityManager,
  scope: PipelineScope,
  filter: { companyIds?: string[]; personIds?: string[]; prospectIds?: string[]; strategyIds?: string[] },
): Promise<BizdevPipelineRun[]> {
  const or: Array<Record<string, unknown>> = []
  if (filter.companyIds?.length) or.push({ customerCompanyId: { $in: filter.companyIds } })
  if (filter.personIds?.length) or.push({ customerPersonId: { $in: filter.personIds } })
  if (filter.prospectIds?.length) or.push({ prospectId: { $in: filter.prospectIds } })
  if (filter.strategyIds?.length) or.push({ subjectKind: 'strategy', subjectId: { $in: filter.strategyIds } })
  if (or.length === 0) return []
  return em.find(
    BizdevPipelineRun,
    { tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null, $or: or } as FilterQuery<BizdevPipelineRun>,
    { orderBy: { updatedAt: 'desc' }, limit: 500 },
  )
}

export function summarizeMatchReason(match: {
  hook: { id: string; title: string } | null
  reason: { useWhen: Array<{ field: string; operator: string; expected: unknown; passed: boolean }>; dontUseWhen: Array<{ field: string; passed: boolean }> }
  closestRejection: { hookId: string; title: string; failedOn: string; trace: Array<{ field: string; operator: string; expected: unknown; passed: boolean }> } | null
}): PipelineMatchReason {
  if (match.hook) {
    const leaves = match.reason.useWhen.map((leaf) => `${leaf.field} ${leaf.operator} ${JSON.stringify(leaf.expected)} ${leaf.passed ? '✓' : '✗'}`)
    return {
      hookId: match.hook.id,
      hookTitle: match.hook.title,
      summary: truncate(leaves.join(' · ') || match.hook.title, TEXT_LIMITS.matchReason) ?? '',
      failedOn: null,
    }
  }
  const rejection = match.closestRejection
  if (!rejection) {
    return { hookId: null, hookTitle: null, summary: 'No Live hook is available for this strategy and channel.', failedOn: null }
  }
  const failing = rejection.trace.filter((leaf) => (rejection.failedOn === 'dont_use_when' ? leaf.passed : !leaf.passed))
  const leaves = failing.map((leaf) => `${leaf.field} ${leaf.operator} ${JSON.stringify(leaf.expected)}`)
  return {
    hookId: rejection.hookId,
    hookTitle: rejection.title,
    summary: truncate(`${rejection.title}: ${rejection.failedOn} — ${leaves.join(' · ') || 'condition not met'}`, TEXT_LIMITS.matchReason) ?? '',
    failedOn: rejection.failedOn,
  }
}
