import type { EntityManager } from '@mikro-orm/postgresql'
import { findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { ActionLog } from '@open-mercato/core/modules/audit_logs/data/entities'
import type { SelenaAuditEntry, SelenaTraceSummary } from '../data/validators'
import { SELENA_DEMO_USERS } from './constants'
import { queryFirst, queryRows, readStringColumn } from './db'
import { findUserIdByEmail } from './seedTenant'
import type { SelenaDataScope } from './claimData'

const TRACE_HREF_PREFIX = '/backend/traces/'
const TASK_HREF_PREFIX = '/backend/tasks/'
const PROPOSED_KEYS = ['outcome', 'suggestedRemedy', 'summary', 'rationale'] as const
const DETAIL_LIMIT = 240

function readObject(value: unknown): Record<string, unknown> | null {
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value)
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null
    } catch {
      return null
    }
  }
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

function truncate(value: string, limit = DETAIL_LIMIT): string {
  return value.length > limit ? `${value.slice(0, limit - 1)}…` : value
}

export function shortToolName(toolName: string): string {
  const parts = toolName.split('.')
  return parts[parts.length - 1] || toolName
}

export type ProposedOutput = { key: string; value: string }

export function readProposedOutput(output: unknown): ProposedOutput | null {
  const record = readObject(output)
  if (!record) return null
  const nested = readObject(record.data) ?? record
  for (const key of PROPOSED_KEYS) {
    const value = nested[key]
    if (typeof value === 'string' && value.trim().length > 0) return { key, value: value.trim() }
  }
  return null
}

export function summarizeProposedOutput(output: unknown): string | null {
  const proposed = readProposedOutput(output)
  return proposed ? truncate(`${proposed.key}: ${proposed.value}`, 160) : null
}

export function uniqueOrdered(values: readonly string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const value of values) {
    if (seen.has(value)) continue
    seen.add(value)
    result.push(value)
  }
  return result
}

export type FormFieldValue = string | number | boolean

export function readFormFields(formData: unknown): Record<string, FormFieldValue> | null {
  const record = readObject(formData)
  if (!record) return null
  const fields: Record<string, FormFieldValue> = {}
  for (const [key, value] of Object.entries(record)) {
    if (typeof value === 'string') {
      if (value.trim().length > 0) fields[key] = truncate(value.trim())
    } else if (typeof value === 'number' || typeof value === 'boolean') {
      fields[key] = value
    }
  }
  return Object.keys(fields).length > 0 ? fields : null
}

export function formatFormData(formData: unknown): string | null {
  const fields = readFormFields(formData)
  if (!fields) return null
  return truncate(Object.entries(fields).map(([key, value]) => `${key}=${String(value)}`).join(', '))
}

async function listClaimWorkflowInstances(em: EntityManager, scope: SelenaDataScope, claimId: string): Promise<Array<{ id: string; context: Record<string, unknown> | null }>> {
  const rows = await queryRows<Record<string, unknown>>(
    em,
    `select id, context from workflow_instances
      where tenant_id = ? and organization_id = ? and context ->> 'claimId' = ? and deleted_at is null
      order by created_at asc`,
    [scope.tenantId, scope.organizationId, claimId],
  )
  return rows.map((row) => ({ id: String(row.id), context: readObject(row.context) }))
}

async function resolveDemoUserLabels(em: EntityManager, tenantId: string): Promise<Map<string, string>> {
  const labels = new Map<string, string>()
  for (const user of SELENA_DEMO_USERS) {
    const userId = await findUserIdByEmail(em, tenantId, user.email)
    if (userId) labels.set(userId, user.email)
  }
  return labels
}

function placeholders(values: readonly unknown[]): string {
  return values.map(() => '?').join(', ')
}

type AgentRunRow = {
  id: string
  agentId: string
  status: string
  createdAt: string | null
  completedAt: string | null
  latencyMs: number | null
  tokens: number | null
  output: unknown
  model: string | null
}

function runDuration(run: AgentRunRow): number | null {
  if (run.latencyMs !== null && Number.isFinite(run.latencyMs)) return run.latencyMs
  if (!run.createdAt || !run.completedAt) return null
  const elapsed = Date.parse(run.completedAt) - Date.parse(run.createdAt)
  return Number.isFinite(elapsed) && elapsed >= 0 ? elapsed : null
}

async function listAgentRuns(em: EntityManager, scope: SelenaDataScope, instanceIds: readonly string[]): Promise<AgentRunRow[]> {
  if (instanceIds.length === 0) return []
  const rows = await queryRows<Record<string, unknown>>(
    em,
    `select id, agent_id, status, created_at, completed_at, latency_ms, input_tokens, output_tokens, output, model
       from agent_runs
      where tenant_id = ? and organization_id = ? and deleted_at is null and workflow_instance_id in (${placeholders(instanceIds)})
      order by created_at asc`,
    [scope.tenantId, scope.organizationId, ...instanceIds],
  )
  return rows.map((row) => {
    const input = Number(row.input_tokens ?? 0) || 0
    const output = Number(row.output_tokens ?? 0) || 0
    return {
      id: String(row.id),
      agentId: readStringColumn(row, 'agent_id') ?? 'agent',
      status: readStringColumn(row, 'status') ?? 'unknown',
      createdAt: readStringColumn(row, 'created_at'),
      completedAt: readStringColumn(row, 'completed_at'),
      latencyMs: row.latency_ms === null || row.latency_ms === undefined ? null : Number(row.latency_ms),
      tokens: input + output > 0 ? input + output : null,
      output: row.output,
      model: readStringColumn(row, 'model'),
    }
  })
}

async function listToolNamesByRun(em: EntityManager, scope: SelenaDataScope, runIds: readonly string[]): Promise<Map<string, string[]>> {
  const result = new Map<string, string[]>()
  if (runIds.length === 0) return result
  const rows = await queryRows<Record<string, unknown>>(
    em,
    `select agent_run_id, tool_name from agent_tool_calls
      where tenant_id = ? and agent_run_id in (${placeholders(runIds)}) order by created_at asc`,
    [scope.tenantId, ...runIds],
  )
  for (const row of rows) {
    const runId = String(row.agent_run_id)
    const toolName = readStringColumn(row, 'tool_name')
    if (!toolName) continue
    const list = result.get(runId) ?? []
    list.push(shortToolName(toolName))
    result.set(runId, list)
  }
  return result
}

export async function loadClaimTraceSummary(em: EntityManager, scope: SelenaDataScope, claimId: string): Promise<SelenaTraceSummary | null> {
  const claim = await queryFirst(em, 'select id from warranty_claims where id = ? and tenant_id = ? and organization_id = ? and deleted_at is null', [claimId, scope.tenantId, scope.organizationId])
  if (!claim) return null
  const instances = await listClaimWorkflowInstances(em, scope, claimId)
  const runs = await listAgentRuns(em, scope, instances.map((instance) => instance.id))
  const tools = await listToolNamesByRun(em, scope, runs.map((run) => run.id))
  return {
    runs: runs.map((run) => {
      const proposed = readProposedOutput(run.output)
      const calls = tools.get(run.id) ?? []
      return {
        runId: run.id,
        agentId: run.agentId,
        status: run.status,
        startedAt: run.createdAt,
        latencyMs: runDuration(run),
        tokens: run.tokens,
        checked: uniqueOrdered(calls),
        proposed: summarizeProposedOutput(run.output),
        href: `${TRACE_HREF_PREFIX}${run.id}`,
        completedAt: run.completedAt,
        model: run.model,
        toolCallCount: calls.length,
        proposedKey: proposed?.key ?? null,
        proposedValue: proposed?.value ?? null,
      }
    }),
  }
}

export function readFiredRuleIds(result: Record<string, unknown>): string[] {
  const lists = [result.fired, result.rules].filter(Array.isArray)
  const fired: string[] = []
  for (const list of lists) {
    for (const entry of list as unknown[]) {
      if (typeof entry === 'string') {
        fired.push(entry)
        continue
      }
      const rule = readObject(entry)
      if (!rule || rule.fired === false || typeof rule.ruleId !== 'string') continue
      fired.push(rule.ruleId)
    }
  }
  return uniqueOrdered(fired)
}

export function readFiredRules(result: Record<string, unknown>): string[] {
  const lists = [result.fired, result.rules].filter(Array.isArray)
  const fired: string[] = []
  for (const list of lists) {
    for (const entry of list as unknown[]) {
      if (typeof entry === 'string') {
        fired.push(entry)
        continue
      }
      const rule = readObject(entry)
      if (!rule || rule.fired === false || typeof rule.ruleId !== 'string') continue
      fired.push(typeof rule.reasonCode === 'string' ? `${rule.ruleId} (${rule.reasonCode})` : rule.ruleId)
    }
  }
  return uniqueOrdered(fired)
}

export function buildGateEntry(result: unknown, at: string | null, gateScope: 'claim' | 'remedy'): SelenaAuditEntry | null {
  const gate = readObject(result)
  if (!gate || !at) return null
  const route = typeof gate.route === 'string' ? gate.route : null
  const fired = readFiredRules(gate)
  const label = gateScope === 'remedy' ? 'remedy gate' : 'gate'
  return {
    at,
    kind: 'gate',
    title: route ? `${label} → ${route}` : label,
    detail: fired.length > 0 ? fired.join(', ') : null,
    actor: null,
    href: null,
    route,
    gateScope,
    ruleIds: readFiredRuleIds(gate),
  }
}

function readGateEntry(context: Record<string, unknown> | null, at: string | null): SelenaAuditEntry | null {
  return buildGateEntry(readObject(context?.gate)?.result, at, 'claim')
}

function readRemedyGateEntry(context: Record<string, unknown> | null, at: string | null): SelenaAuditEntry | null {
  return buildGateEntry(readObject(context?.remedy)?.result, at, 'remedy')
}

export async function loadClaimAudit(
  em: EntityManager,
  scope: SelenaDataScope,
  claimId: string,
): Promise<{ claimId: string; claimNumber: string | null; entries: SelenaAuditEntry[] } | null> {
  const claim = await queryFirst(em, 'select id, claim_number from warranty_claims where id = ? and tenant_id = ? and organization_id = ? and deleted_at is null', [claimId, scope.tenantId, scope.organizationId])
  if (!claim) return null
  const users = await resolveDemoUserLabels(em, scope.tenantId)
  const actorLabel = (userId: string | null): string | null => (userId ? users.get(userId) ?? userId : null)
  const instances = await listClaimWorkflowInstances(em, scope, claimId)
  const instanceIds = instances.map((instance) => instance.id)
  const runs = await listAgentRuns(em, scope, instanceIds)
  const runTools = await listToolNamesByRun(em, scope, runs.map((run) => run.id))
  const entries: SelenaAuditEntry[] = []
  for (const run of runs) {
    const proposed = readProposedOutput(run.output)
    entries.push({
      at: run.createdAt ?? new Date(0).toISOString(),
      kind: 'agent_run',
      title: run.agentId,
      detail: [run.status, run.model, summarizeProposedOutput(run.output)].filter(Boolean).join(' · ') || null,
      actor: null,
      href: `${TRACE_HREF_PREFIX}${run.id}`,
      runId: run.id,
      agentId: run.agentId,
      toolNames: uniqueOrdered(runTools.get(run.id) ?? []),
      status: run.status,
      model: run.model,
      durationMs: runDuration(run),
      tokens: run.tokens,
      proposedKey: proposed?.key ?? null,
      proposedValue: proposed?.value ?? null,
    })
  }
  const decider = runs.filter((run) => run.agentId.endsWith('claim_decider')).pop()
  const communicator = runs.filter((run) => run.agentId.endsWith('claim_communicator')).pop()
  for (const instance of instances) {
    const gate = readGateEntry(instance.context, decider?.completedAt ?? decider?.createdAt ?? null)
    if (gate) entries.push(gate)
    const remedyGate = readRemedyGateEntry(instance.context, communicator?.completedAt ?? communicator?.createdAt ?? null)
    if (remedyGate) entries.push(remedyGate)
  }
  if (instanceIds.length > 0) {
    const tasks = await queryRows<Record<string, unknown>>(
      em,
      `select id, task_name, status, completed_by, completed_at, form_data, created_at from user_tasks
        where tenant_id = ? and workflow_instance_id in (${placeholders(instanceIds)}) order by created_at asc`,
      [scope.tenantId, ...instanceIds],
    )
    for (const task of tasks) {
      const completedAt = readStringColumn(task, 'completed_at')
      const taskName = readStringColumn(task, 'task_name')
      const taskStatus = readStringColumn(task, 'status')
      entries.push({
        at: completedAt ?? readStringColumn(task, 'created_at') ?? new Date(0).toISOString(),
        kind: 'human_decision',
        title: `${taskName ?? 'task'} (${taskStatus ?? 'unknown'})`,
        detail: formatFormData(task.form_data),
        actor: actorLabel(readStringColumn(task, 'completed_by')),
        href: `${TASK_HREF_PREFIX}${String(task.id)}`,
        taskName,
        taskStatus,
        formData: readFormFields(task.form_data),
      })
    }
    const proposals = await queryRows<Record<string, unknown>>(
      em,
      `select id, agent_id, disposition, disposition_by, disposition_reason, updated_at, created_at from agent_proposals
        where tenant_id = ? and organization_id = ? and deleted_at is null and workflow_instance_id in (${placeholders(instanceIds)})
        order by created_at asc`,
      [scope.tenantId, scope.organizationId, ...instanceIds],
    )
    for (const proposal of proposals) {
      const disposition = readStringColumn(proposal, 'disposition') ?? 'pending'
      const agentId = readStringColumn(proposal, 'agent_id')
      entries.push({
        at: readStringColumn(proposal, disposition === 'pending' ? 'created_at' : 'updated_at') ?? new Date(0).toISOString(),
        kind: 'proposal_disposition',
        title: `${agentId ?? 'agent'} → ${disposition}`,
        detail: readStringColumn(proposal, 'disposition_reason'),
        actor: actorLabel(readStringColumn(proposal, 'disposition_by')),
        href: null,
        agentId,
        disposition,
      })
    }
  }
  const actions = await findWithDecryption(
    em,
    ActionLog,
    {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      deletedAt: null,
      $or: [{ resourceId: claimId }, { parentResourceId: claimId }],
    },
    { orderBy: { createdAt: 'asc' }, limit: 200 },
    scope,
  )
  for (const action of actions) {
    entries.push({
      at: action.createdAt instanceof Date ? action.createdAt.toISOString() : new Date(0).toISOString(),
      kind: 'command',
      title: action.commandId ?? 'command',
      detail: action.actionLabel ?? null,
      actor: actorLabel(action.actorUserId ?? null),
      href: null,
      commandId: action.commandId ?? null,
    })
  }
  entries.sort((left, right) => Date.parse(left.at) - Date.parse(right.at))
  return { claimId, claimNumber: readStringColumn(claim, 'claim_number'), entries }
}
