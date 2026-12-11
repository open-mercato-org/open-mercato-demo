import {
  NORDIS_CREDIT_NOTE_ACTION,
  NORDIS_CUSTOMER_REPLY_ACTION,
  NORDIS_GOODWILL_ACTION,
  NORDIS_REPLACEMENT_ORDER_ACTION,
  NORDIS_TASK_ACTION,
  communicatorActionSchema,
  type CommunicatorAction,
  type NordisGoodwillRecord,
  type NordisRemedyPlan,
} from '../data/validators'

function collectActionLists(payload: unknown): unknown[][] {
  if (!payload || typeof payload !== 'object') return []
  const record = payload as { options?: unknown; actions?: unknown; proposal?: { actions?: unknown } }
  const lists: unknown[][] = []
  if (Array.isArray(record.options)) {
    for (const option of record.options) {
      if (!option || typeof option !== 'object') continue
      const actions = (option as { actions?: unknown }).actions
      if (Array.isArray(actions)) lists.push(actions)
    }
  }
  if (Array.isArray(record.actions)) lists.push(record.actions)
  if (Array.isArray(record.proposal?.actions)) lists.push(record.proposal.actions)
  return lists
}

export function extractCommunicatorActions(payload: unknown, claimId: string): CommunicatorAction[] {
  for (const list of collectActionLists(payload)) {
    const parsed = list
      .map((action) => communicatorActionSchema.safeParse(action))
      .filter((result) => result.success)
      .map((result) => (result.success ? result.data : null))
      .filter((action): action is CommunicatorAction => action !== null && action.payload.claimId === claimId)
    if (parsed.length > 0) return parsed
  }
  return []
}

export function buildRemedyPlan(actions: readonly CommunicatorAction[]): NordisRemedyPlan {
  const plan: NordisRemedyPlan = { reply: null, goodwill: null, creditNote: null, replacement: null, tasks: [] }
  for (const action of actions) {
    switch (action.type) {
      case NORDIS_CUSTOMER_REPLY_ACTION:
        plan.reply = plan.reply ?? action.payload.reply
        break
      case NORDIS_GOODWILL_ACTION:
        plan.goodwill = plan.goodwill ?? action.payload.goodwill
        break
      case NORDIS_CREDIT_NOTE_ACTION:
        plan.creditNote = plan.creditNote ?? action.payload.creditNote
        break
      case NORDIS_REPLACEMENT_ORDER_ACTION:
        plan.replacement = plan.replacement ?? action.payload.replacement
        break
      case NORDIS_TASK_ACTION:
        plan.tasks.push(action.payload.task)
        break
    }
  }
  return plan
}

export function remedyActionsToExecute(actions: readonly CommunicatorAction[]): CommunicatorAction[] {
  const seen = new Set<string>()
  return actions.filter((action) => {
    if (action.type === NORDIS_CUSTOMER_REPLY_ACTION) return false
    if (action.type === NORDIS_TASK_ACTION) return true
    if (seen.has(action.type)) return false
    seen.add(action.type)
    return true
  })
}

export const NORDIS_GOODWILL_CONFIG_PREFIX = 'goodwill:'

export function estimateGoodwillOrderValue(params: { quantity: number; unitPriceNet: number; discountPct: number }): number {
  const quantity = Math.max(0, params.quantity)
  const pct = Math.min(100, Math.max(0, params.discountPct))
  return Math.round(quantity * params.unitPriceNet * (1 - pct / 100) * 100) / 100
}

export function buildGoodwillRecord(params: {
  claimId: string
  customerId: string | null
  sku: string
  discountPct: number
  validUntil: string
  quantity: number
  unitPriceNet: number
  currency: string
  grantedAt: Date
}): NordisGoodwillRecord {
  return {
    claimId: params.claimId,
    customerId: params.customerId,
    sku: params.sku,
    discountPct: params.discountPct,
    validUntil: params.validUntil,
    estimatedOrderValue: estimateGoodwillOrderValue(params),
    currency: params.currency,
    grantedAt: params.grantedAt.toISOString(),
  }
}

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const DEFAULT_TASK_DUE_DAYS = 3

export function resolveTaskDueDate(value: string | null | undefined, now: Date = new Date()): string {
  const trimmed = typeof value === 'string' ? value.trim() : ''
  if (ISO_DATE_PATTERN.test(trimmed) && !Number.isNaN(new Date(`${trimmed}T00:00:00Z`).getTime())) return trimmed
  return new Date(now.getTime() + DEFAULT_TASK_DUE_DAYS * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
}
