import type { NordisAuditEntry, NordisTraceSummary } from '../../data/validators'
import { humanizeKey, normalizeToolName, ruleCode, type NordisLabel } from '../labels'

export type AgentRole = 'researcher' | 'decider' | 'communicator' | 'lot' | 'other'

export function agentRole(agentId: string | null | undefined): AgentRole {
  const name = normalizeToolName(agentId ?? '')
  if (name.endsWith('researcher') && !name.startsWith('lot_')) return 'researcher'
  if (name.endsWith('decider')) return 'decider'
  if (name.endsWith('communicator')) return 'communicator'
  if (name.startsWith('lot_')) return 'lot'
  return 'other'
}

export function stripRulePrefix(text: string): string {
  const stripped = text.replace(/^\s*R\d+\s*[:·-]\s*/i, '').trim()
  if (stripped.length === 0) return text.trim()
  return stripped.charAt(0).toUpperCase() + stripped.slice(1)
}

export type RuleChip = { code: string; key: string; fallback: string }

export function ruleChip(ruleId: string): RuleChip {
  const code = ruleCode(ruleId) ?? ruleId
  return { code, key: `nordis_demo.gate.rules.${code}`, fallback: humanizeKey(ruleId) }
}

const GATE_SENTENCES: Record<string, string> = {
  'claim.advisor': 'Rule gate sent the claim to the technical advisor',
  'claim.quality_manager': 'Rule gate sent the claim to the quality manager',
  'claim.auto': 'Rule gate let the agents execute the decision automatically',
  'claim.blocked': 'Rule gate stopped the claim for a manual review',
  'remedy.execute': 'Remedy gate let the remedies run automatically',
  'remedy.quality_manager': 'Remedy gate sent the remedies to the quality manager',
}

export function gateSentence(scope: 'claim' | 'remedy' | null | undefined, route: string | null | undefined): NordisLabel {
  const resolvedScope = scope ?? 'claim'
  const resolvedRoute = (route ?? 'unknown').trim().toLowerCase() || 'unknown'
  const id = `${resolvedScope}.${resolvedRoute}`
  const fallback = GATE_SENTENCES[id]
    ?? (resolvedScope === 'remedy' ? 'Remedy gate checked the remedies' : 'Rule gate checked the decision')
  return { key: `nordis_demo.claimAudit.gateSentence.${resolvedScope}.${resolvedRoute}`, fallback }
}

const ROUTE_FALLBACKS: Record<string, string> = {
  advisor: 'Technical advisor',
  auto: 'Auto-execute',
  blocked: 'Blocked, manual review',
  quality_manager: 'Quality manager',
}

export function gateRouteLabel(route: string): NordisLabel {
  return { key: `nordis_demo.claimInsight.gate.routes.${route}`, fallback: ROUTE_FALLBACKS[route] ?? humanizeKey(route) }
}

export function isTokenLike(value: string): boolean {
  return /^[a-z0-9]+(?:[_.-][a-z0-9]+)*$/.test(value.trim())
}

export type OptionalLabel = { key: string | null; fallback: string }

export function formFieldValueLabel(value: string | number | boolean): OptionalLabel {
  if (typeof value === 'boolean') return value ? { key: 'nordis_demo.claimAudit.formValues.yes', fallback: 'Yes' } : { key: 'nordis_demo.claimAudit.formValues.no', fallback: 'No' }
  if (typeof value === 'number') return { key: null, fallback: String(value) }
  if (!isTokenLike(value)) return { key: null, fallback: value }
  return { key: `nordis_demo.claimAudit.formValues.${value.trim().replace(/[.-]/g, '_')}`, fallback: humanizeKey(value) }
}

export function formFieldKeyLabel(key: string): NordisLabel {
  return { key: `nordis_demo.claimAudit.formFields.${key}`, fallback: humanizeKey(key) }
}

export function hasTimestamp(at: string | null | undefined): boolean {
  if (!at) return false
  const time = Date.parse(at)
  return Number.isFinite(time) && time > 0
}

export type AuditSummary = {
  agentRuns: number
  completedRuns: number
  toolCalls: number
  gateRoute: string | null
  firedRules: number
  humanDecided: number
  humanWaiting: number
}

const DONE_RUN_STATUSES = new Set(['completed', 'ok', 'succeeded'])
const DECIDED_TASK_STATUSES = new Set(['completed'])
const WAITING_TASK_STATUSES = new Set(['pending', 'in_progress', 'escalated'])

export function summarizeAudit(entries: readonly NordisAuditEntry[], runs: NordisTraceSummary['runs']): AuditSummary {
  const claimGates = entries.filter((entry) => entry.kind === 'gate' && (entry.gateScope ?? 'claim') === 'claim')
  const lastGate = claimGates[claimGates.length - 1] ?? null
  const tasks = entries.filter((entry) => entry.kind === 'human_decision')
  const taskStatus = (entry: NordisAuditEntry) => (entry.taskStatus ?? '').toLowerCase()
  return {
    agentRuns: runs.length,
    completedRuns: runs.filter((run) => DONE_RUN_STATUSES.has(run.status.toLowerCase())).length,
    toolCalls: runs.reduce((total, run) => total + (run.toolCallCount ?? run.checked.length), 0),
    gateRoute: lastGate?.route ?? null,
    firedRules: lastGate?.ruleIds?.length ?? 0,
    humanDecided: tasks.filter((entry) => DECIDED_TASK_STATUSES.has(taskStatus(entry))).length,
    humanWaiting: tasks.filter((entry) => WAITING_TASK_STATUSES.has(taskStatus(entry))).length,
  }
}
