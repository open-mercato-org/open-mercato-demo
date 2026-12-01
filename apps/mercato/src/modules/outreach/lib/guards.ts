import type { DraftChannel, OutreachState, TouchAction, TouchOutcome } from '../data/constants'
import type { FigureUsed, MatchLeafTrace } from '../data/entities'
import { checkChannelText } from './channels'
import { checkLabelledNumbers, type PublishedFigureLike } from './labelledNumbers'

export type GuardCode =
  | 'prospect_on_hold'
  | 'connection_pending'
  | 'text_limit'
  | 'hook_not_live'
  | 'draft_requires_confirmed_facts'
  | 'hook_no_longer_matches'
  | 'unlabelled_number'

export type GuardViolation = {
  status: 409 | 422
  code: GuardCode
  field?: 'body' | 'subject' | 'factsUsed' | 'hookId'
  details: Record<string, unknown>
}

export type GuardHook = {
  id: string
  title: string
  status: string
  channels: readonly string[]
  publishedFigures: readonly PublishedFigureLike[]
}

export type GuardFact = {
  id: string
  status: string
  customerCompanyId: string
}

export type GuardMatch = {
  hook: { id: string; title: string } | null
  reason: { useWhen: MatchLeafTrace[]; dontUseWhen: MatchLeafTrace[] }
  rejected: Array<{ hookId: string; title: string; failedOn: string; trace: MatchLeafTrace[] }>
  closestRejection: { hookId: string; title: string; failedOn: string; trace: MatchLeafTrace[] } | null
}

export type DraftGuardInput = {
  channel: DraftChannel
  subject: string | null
  body: string
  factIds: readonly string[]
  prospect: { customerCompanyId: string; outreachState: OutreachState | string }
  pendingConnection: boolean
  hook: GuardHook | null
  facts: readonly GuardFact[]
  match?: GuardMatch | null
  checkMatch: boolean
}

export type DraftGuardOutcome =
  | { ok: true; figuresUsed: FigureUsed[] }
  | { ok: false; violation: GuardViolation }

function fail(violation: GuardViolation): DraftGuardOutcome {
  return { ok: false, violation }
}

export function checkFactsConfirmed(
  factIds: readonly string[],
  facts: readonly GuardFact[],
  customerCompanyId: string,
): GuardViolation | null {
  if (factIds.length === 0) {
    return { status: 422, code: 'draft_requires_confirmed_facts', field: 'factsUsed', details: { offenders: [], reason: 'empty' } }
  }
  const byId = new Map(facts.map((fact) => [fact.id, fact]))
  const offenders: Array<{ factId: string; reason: 'missing' | 'not_confirmed' | 'other_company'; status?: string }> = []
  for (const factId of new Set(factIds)) {
    const fact = byId.get(factId)
    if (!fact) offenders.push({ factId, reason: 'missing' })
    else if (fact.customerCompanyId !== customerCompanyId) offenders.push({ factId, reason: 'other_company' })
    else if (fact.status !== 'confirmed') offenders.push({ factId, reason: 'not_confirmed', status: fact.status })
  }
  if (offenders.length === 0) return null
  return { status: 422, code: 'draft_requires_confirmed_facts', field: 'factsUsed', details: { offenders } }
}

export function checkHookLive(hook: GuardHook | null, channel: DraftChannel): GuardViolation | null {
  if (!hook) return { status: 422, code: 'hook_not_live', field: 'hookId', details: { reason: 'missing' } }
  if (hook.status !== 'live') {
    return { status: 422, code: 'hook_not_live', field: 'hookId', details: { hookId: hook.id, status: hook.status, reason: 'status' } }
  }
  if (!hook.channels.includes(channel)) {
    return {
      status: 422,
      code: 'hook_not_live',
      field: 'hookId',
      details: { hookId: hook.id, channel, channels: [...hook.channels], reason: 'channel' },
    }
  }
  return null
}

export function checkHookStillMatches(hookId: string, match: GuardMatch | null | undefined): GuardViolation | null {
  if (match?.hook?.id === hookId) return null
  const ownRejection = match?.rejected.find((entry) => entry.hookId === hookId) ?? null
  return {
    status: 422,
    code: 'hook_no_longer_matches',
    field: 'hookId',
    details: {
      hookId,
      matchedHookId: match?.hook?.id ?? null,
      matchedHookTitle: match?.hook?.title ?? null,
      rejection: ownRejection ?? match?.closestRejection ?? null,
    },
  }
}

export function evaluateDraftGuards(input: DraftGuardInput): DraftGuardOutcome {
  if (input.prospect.outreachState === 'on_hold') {
    return fail({ status: 409, code: 'prospect_on_hold', details: {} })
  }
  if (input.pendingConnection) {
    return fail({ status: 409, code: 'connection_pending', details: {} })
  }
  const textViolations = checkChannelText(input.channel, input.body, input.subject)
  if (textViolations.length > 0) {
    const first = textViolations[0]
    return fail({
      status: 422,
      code: 'text_limit',
      field: first.field,
      details: { violations: textViolations, count: first.count, limit: first.limit, reason: first.reason, channel: input.channel },
    })
  }
  const hookViolation = checkHookLive(input.hook, input.channel)
  if (hookViolation || !input.hook) return fail(hookViolation ?? { status: 422, code: 'hook_not_live', details: {} })
  const factViolation = checkFactsConfirmed(input.factIds, input.facts, input.prospect.customerCompanyId)
  if (factViolation) return fail(factViolation)
  if (input.checkMatch) {
    const matchViolation = checkHookStillMatches(input.hook.id, input.match)
    if (matchViolation) return fail(matchViolation)
  }
  const numbers = checkLabelledNumbers([input.subject, input.body], input.hook.publishedFigures)
  if (!numbers.ok) {
    const offender = numbers.offenders[0]
    return fail({
      status: 422,
      code: 'unlabelled_number',
      field: 'body',
      details: { token: offender.token, allowed: numbers.allowed, offenders: numbers.offenders },
    })
  }
  return {
    ok: true,
    figuresUsed: numbers.figuresUsed.map((figure) => ({
      key: figure.key,
      label: figure.label ?? null,
      value: figure.value,
      unit: figure.unit ?? null,
    })),
  }
}

export type ActorAccessInput = {
  actorUserId: string | null
  systemActor: boolean
  isAgent: boolean
  ownerUserId: string | null
  operatorUserId: string | null
}

export type ActorAccessDecision =
  | { allowed: true; role: 'owner' | 'operator' | 'system' }
  | { allowed: false; code: 'agent_not_allowed' | 'not_owner_or_operator' }

export function decideOwnerOrOperator(input: ActorAccessInput): ActorAccessDecision {
  if (!input.actorUserId) {
    return input.systemActor ? { allowed: true, role: 'system' } : { allowed: false, code: 'not_owner_or_operator' }
  }
  if (input.isAgent) return { allowed: false, code: 'agent_not_allowed' }
  if (input.ownerUserId && input.ownerUserId === input.actorUserId) return { allowed: true, role: 'owner' }
  if (input.operatorUserId && input.operatorUserId === input.actorUserId) return { allowed: true, role: 'operator' }
  return { allowed: false, code: 'not_owner_or_operator' }
}

const OUTCOME_TRANSITIONS: Record<TouchOutcome, readonly TouchOutcome[]> = {
  pending: ['accepted', 'replied', 'no_reply', 'declined', 'call_booked', 'bounced'],
  no_reply: ['replied', 'declined', 'call_booked'],
  accepted: ['replied', 'declined', 'call_booked'],
  replied: ['call_booked', 'declined'],
  call_booked: [],
  declined: [],
  bounced: [],
}

const ACCEPTANCE_ACTIONS: readonly TouchAction[] = ['connection_request', 'intro_request']

export function isOutcomeAllowedForAction(action: TouchAction, outcome: TouchOutcome): boolean {
  if (outcome === 'accepted') return ACCEPTANCE_ACTIONS.includes(action)
  if (outcome === 'no_reply') return action !== 'connection_request'
  return true
}

export function canTransitionOutcome(action: TouchAction, from: TouchOutcome, to: TouchOutcome): boolean {
  if (from === to) return false
  if (!isOutcomeAllowedForAction(action, to)) return false
  return OUTCOME_TRANSITIONS[from].includes(to)
}

export function nextOutreachState(
  touch: { action: TouchAction; outcome: TouchOutcome },
  currentState: OutreachState | string,
): OutreachState | null {
  if (touch.outcome === 'call_booked') return 'converted'
  if (currentState === 'converted') return null
  if (touch.action === 'connection_request') {
    if (touch.outcome === 'pending') return 'awaiting_connection'
    if (currentState === 'awaiting_connection') return 'active'
  }
  if (touch.outcome === 'replied' || touch.outcome === 'accepted') return currentState === 'active' ? null : 'active'
  if (currentState === 'follow_up_due' && touch.outcome === 'pending' && (touch.action === 'message' || touch.action === 'follow_up')) {
    return 'active'
  }
  return null
}
