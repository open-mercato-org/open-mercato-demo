import type { ConditionNode, HookChannel, MatchContext } from '../data/validators'
import { traceCondition, type LeafTrace } from './conditionTrace'

export type { LeafTrace } from './conditionTrace'

export type MatcherHook = {
  id: string
  title: string
  strategyId: string | null
  status: string
  channels: readonly string[]
  priority: number
  updatedAt: Date | string
  useWhen: ConditionNode | null
  dontUseWhen: ConditionNode | null
}

export type HookRejection = {
  hookId: string
  title: string
  failedOn: 'use_when' | 'dont_use_when' | 'channel'
  trace: LeafTrace[]
}

export type HookMatch = {
  hook: { id: string; title: string } | null
  reason: { useWhen: LeafTrace[]; dontUseWhen: LeafTrace[] }
  rejected: HookRejection[]
  closestRejection: HookRejection | null
}

export type HookEvaluationData = {
  company: MatchContext['company']
  person: MatchContext['person']
  channel: HookChannel
  facts: Record<string, { value: string; observedAt: string; ageDays: number }>
  factKeys: string[]
  triggers: Record<string, { ageDays: number }>
  triggerKeys: string[]
}

export type MatchOptions = {
  strategyId: string | null
  now?: Date
}

export function normalizeContextKey(key: string): string {
  return key.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_')
}

export function buildEvaluationData(context: MatchContext): HookEvaluationData {
  const facts: HookEvaluationData['facts'] = {}
  for (const [key, fact] of Object.entries(context.facts)) {
    facts[normalizeContextKey(key)] = { value: fact.value, observedAt: fact.observedAt, ageDays: fact.ageDays }
  }
  const triggers: HookEvaluationData['triggers'] = {}
  for (const trigger of context.triggers) {
    const key = normalizeContextKey(trigger.key)
    const existing = triggers[key]
    if (!existing || trigger.ageDays < existing.ageDays) triggers[key] = { ageDays: trigger.ageDays }
  }
  return {
    company: { ...context.company },
    person: { ...context.person },
    channel: context.channel,
    facts,
    factKeys: Object.keys(facts).sort(),
    triggers,
    triggerKeys: Object.keys(triggers).sort(),
  }
}

function toTime(value: Date | string): number {
  const time = value instanceof Date ? value.getTime() : new Date(value).getTime()
  return Number.isFinite(time) ? time : 0
}

export function orderCandidates<T extends MatcherHook>(hooks: readonly T[], strategyId: string | null): T[] {
  return hooks
    .filter((hook) => hook.status === 'live')
    .filter((hook) => hook.strategyId === null || hook.strategyId === strategyId)
    .sort((left, right) => {
      if (right.priority !== left.priority) return right.priority - left.priority
      const byUpdated = toTime(right.updatedAt) - toTime(left.updatedAt)
      if (byUpdated !== 0) return byUpdated
      return left.id.localeCompare(right.id)
    })
}

function passRatio(trace: readonly LeafTrace[]): number {
  if (trace.length === 0) return 0
  return trace.filter((leaf) => leaf.passed).length / trace.length
}

function closenessRank(rejection: HookRejection): number {
  if (rejection.failedOn === 'dont_use_when') return 2
  if (rejection.failedOn === 'use_when') return 1 + passRatio(rejection.trace) * 0.99
  return 0
}

export function pickClosestRejection(rejected: readonly HookRejection[]): HookRejection | null {
  let best: HookRejection | null = null
  let bestRank = -1
  for (const rejection of rejected) {
    const rank = closenessRank(rejection)
    if (rank > bestRank) {
      best = rejection
      bestRank = rank
    }
  }
  return best
}

export function matchHook(hooks: readonly MatcherHook[], context: MatchContext, options: MatchOptions): HookMatch {
  const data: Record<string, unknown> = buildEvaluationData(context)
  const now = options.now ?? new Date()
  const evaluationContext = { now, today: now }
  const rejected: HookRejection[] = []
  for (const hook of orderCandidates(hooks, options.strategyId)) {
    if (!hook.channels.includes(context.channel)) {
      rejected.push({ hookId: hook.id, title: hook.title, failedOn: 'channel', trace: [] })
      continue
    }
    const useWhen = traceCondition(hook.useWhen, data, evaluationContext)
    if (!useWhen.result) {
      rejected.push({ hookId: hook.id, title: hook.title, failedOn: 'use_when', trace: useWhen.leaves })
      continue
    }
    const dontUseWhen = traceCondition(hook.dontUseWhen, data, evaluationContext)
    if (dontUseWhen.result) {
      rejected.push({ hookId: hook.id, title: hook.title, failedOn: 'dont_use_when', trace: dontUseWhen.leaves })
      continue
    }
    return {
      hook: { id: hook.id, title: hook.title },
      reason: { useWhen: useWhen.leaves, dontUseWhen: dontUseWhen.leaves },
      rejected,
      closestRejection: null,
    }
  }
  return {
    hook: null,
    reason: { useWhen: [], dontUseWhen: [] },
    rejected,
    closestRejection: pickClosestRejection(rejected),
  }
}
