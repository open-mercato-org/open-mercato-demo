import type { StatusBadgeVariant } from '@open-mercato/ui/primitives/status-badge'

export type SelenaLabel = { key: string; fallback: string }

const ACRONYMS = new Set(['crm', 'erp', 'qm', 'qa', 'id', 'sku', 'eur', 'ai', 'pdf'])

export function normalizeToolName(tool: string): string {
  return tool.split(/__|\./).pop() || tool
}

export function humanizeKey(key: string): string {
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[\s_.\-:]+/)
    .filter((word) => word.length > 0)
    .map((word) => (ACRONYMS.has(word.toLowerCase()) ? word.toUpperCase() : word.toLowerCase()))
  if (words.length === 0) return key
  const [first, ...rest] = words
  return [first.charAt(0).toUpperCase() + first.slice(1), ...rest].join(' ')
}

const TOOL_LABELS: Record<string, string> = {
  get_claim: 'Read the claim e-mail',
  find_customer: 'Looked up the customer in CRM',
  find_invoice: 'Checked the invoice',
  get_product: 'Read the product datasheet',
  get_lot: 'Checked the production lot',
  get_weather: 'Checked the weather on the installation day',
  list_claims_for_lot: 'Looked for other claims on the lot',
  list_claim_statuses: 'Checked the allowed decisions',
  get_lot_alert: 'Read the lot quality alert',
}

export function toolLabel(tool: string): SelenaLabel {
  const name = normalizeToolName(tool)
  return { key: `selena_demo.ui.tools.${name}`, fallback: TOOL_LABELS[name] ?? humanizeKey(name) }
}

const AGENT_FALLBACKS: Record<string, string> = {
  claim_researcher: 'Claim researcher',
  claim_decider: 'Claim decider',
  claim_communicator: 'Customer reply writer',
  lot_quality_researcher: 'Lot quality researcher',
  lot_quality_actions: 'Lot quality actions',
}

export function agentLabel(agentId: string): SelenaLabel {
  const name = normalizeToolName(agentId)
  return { key: `selena_demo.agents.${name}`, fallback: AGENT_FALLBACKS[name] ?? humanizeKey(name) }
}

export function ruleCode(ruleId: string): string | null {
  const match = /^r(\d+)\b/i.exec(ruleId.trim()) ?? /(?:^|[._])r(\d+)(?:[._]|$)/i.exec(ruleId)
  return match ? `R${match[1]}` : null
}

const COMMAND_LABELS: Record<string, string> = {
  'warranty_claims.claim.create': 'Claim created from the e-mail',
  'warranty_claims.claim.submit': 'Claim submitted',
  'warranty_claims.claim.update': 'Claim updated',
  'warranty_claims.claim.comment': 'Comment added',
  'warranty_claims.claim.transition': 'Claim status changed',
  'warranty_claims.claim.escalate': 'Claim escalated',
  'warranty_claims.claim.create_credit_memo': 'Credit note created',
  'warranty_claims.claim.create_replacement_order': 'Replacement order created',
  'selena_demo.claim.start_review': 'Review started',
  'selena_demo.claim.apply_disposition': 'Decision applied',
  'selena_demo.customer_reply.record': 'Customer reply recorded',
  'selena_demo.goodwill.grant': 'Goodwill discount granted',
  'selena_demo.credit_note.create': 'Credit note created',
  'selena_demo.replacement_order.create': 'Replacement order created',
  'selena_demo.task.create': 'Follow-up task created',
  'selena_demo.claim.closure_check': 'Closure checked',
}

export function commandLabel(commandId: string): SelenaLabel {
  return {
    key: `selena_demo.ui.commands.${commandId.replace(/\./g, '_')}`,
    fallback: COMMAND_LABELS[commandId] ?? humanizeKey(commandId.split('.').slice(-2).join(' ')),
  }
}

type StatusEntry = { variant: StatusBadgeVariant; fallback: string }

const STATUS_MAPS: Record<string, Record<string, StatusEntry>> = {
  run: {
    completed: { variant: 'success', fallback: 'Done' },
    ok: { variant: 'success', fallback: 'Done' },
    succeeded: { variant: 'success', fallback: 'Done' },
    running: { variant: 'info', fallback: 'Working' },
    pending: { variant: 'neutral', fallback: 'Queued' },
    failed: { variant: 'error', fallback: 'Failed' },
    error: { variant: 'error', fallback: 'Failed' },
    cancelled: { variant: 'neutral', fallback: 'Cancelled' },
  },
  task: {
    pending: { variant: 'warning', fallback: 'Waiting for a person' },
    in_progress: { variant: 'info', fallback: 'In progress' },
    completed: { variant: 'success', fallback: 'Decided' },
    cancelled: { variant: 'neutral', fallback: 'Cancelled' },
    escalated: { variant: 'warning', fallback: 'Escalated' },
  },
  workflow: {
    running: { variant: 'info', fallback: 'Running' },
    paused: { variant: 'warning', fallback: 'Waiting' },
    waiting_for_activities: { variant: 'info', fallback: 'Working' },
    completed: { variant: 'success', fallback: 'Completed' },
    failed: { variant: 'error', fallback: 'Failed' },
    cancelled: { variant: 'neutral', fallback: 'Cancelled' },
  },
  claim: {
    draft: { variant: 'neutral', fallback: 'Draft' },
    submitted: { variant: 'info', fallback: 'Submitted' },
    in_review: { variant: 'info', fallback: 'In review' },
    info_requested: { variant: 'warning', fallback: 'Info requested' },
    approved: { variant: 'success', fallback: 'Approved' },
    rejected: { variant: 'error', fallback: 'Rejected' },
    resolved: { variant: 'success', fallback: 'Resolved' },
    closed: { variant: 'neutral', fallback: 'Closed' },
    cancelled: { variant: 'neutral', fallback: 'Cancelled' },
  },
  decision: {
    accepted: { variant: 'success', fallback: 'Accept' },
    rejected_application_error: { variant: 'error', fallback: 'Reject: application error' },
    lab_test_required: { variant: 'warning', fallback: 'Lab test required' },
    need_more_info: { variant: 'warning', fallback: 'Ask for more information' },
    approved: { variant: 'success', fallback: 'Approved' },
    rejected: { variant: 'error', fallback: 'Rejected' },
    pending: { variant: 'warning', fallback: 'Waiting for a decision' },
    executed: { variant: 'success', fallback: 'Executed' },
  },
  lot: {
    active: { variant: 'success', fallback: 'Available' },
    available: { variant: 'success', fallback: 'Available' },
    hold: { variant: 'error', fallback: 'On hold' },
    on_hold: { variant: 'error', fallback: 'On hold' },
    blocked: { variant: 'error', fallback: 'Blocked' },
    quarantine: { variant: 'warning', fallback: 'Quarantine' },
    expired: { variant: 'neutral', fallback: 'Expired' },
  },
  alert: {
    active: { variant: 'warning', fallback: 'Active' },
    decided: { variant: 'success', fallback: 'Decided' },
    resolved: { variant: 'success', fallback: 'Resolved' },
    closed: { variant: 'neutral', fallback: 'Closed' },
    rejected: { variant: 'neutral', fallback: 'Dismissed' },
  },
  inbox: {
    not_sent: { variant: 'neutral', fallback: 'Not sent yet' },
    in_progress: { variant: 'info', fallback: 'Agents working' },
    waiting_for_me: { variant: 'warning', fallback: 'Waiting for you' },
    waiting_for_person: { variant: 'warning', fallback: 'Waiting for a reviewer' },
    closed: { variant: 'success', fallback: 'Closed' },
  },
}

export type SelenaStatusKind = 'run' | 'task' | 'workflow' | 'claim' | 'decision' | 'lot' | 'alert' | 'inbox'

export function statusPresentation(kind: SelenaStatusKind, value: string | null | undefined): { variant: StatusBadgeVariant; label: SelenaLabel } {
  const normalized = (value ?? '').trim().toLowerCase()
  const entry = STATUS_MAPS[kind]?.[normalized]
  return {
    variant: entry?.variant ?? 'neutral',
    label: { key: `selena_demo.ui.status.${kind}.${normalized || 'unknown'}`, fallback: entry?.fallback ?? humanizeKey(normalized || 'unknown') },
  }
}

export function formatElapsed(ms: number | null | undefined): string | null {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return null
  const totalSeconds = Math.round(ms / 1000)
  if (totalSeconds < 60) return `${totalSeconds}s`
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}m ${String(seconds).padStart(2, '0')}s`
}
