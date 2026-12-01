import {
  FOLLOW_UP_ACTIONS,
  FOLLOW_UP_AFTER_DAYS,
  ON_HOLD_AFTER_UNANSWERED,
  REPLY_OUTCOMES,
  type OutreachState,
  type TouchAction,
  type TouchOutcome,
} from '../data/constants'

const DAY_MS = 86_400_000

export type SweepTouch = {
  id: string
  action: TouchAction
  outcome: TouchOutcome
  occurredAt: Date
  followUpDueAt: Date | null
}

export type ProspectSweepInput = {
  touches: readonly SweepTouch[]
  now: Date
  currentState: OutreachState | string
  lastHeldAt: Date | null
}

export type ProspectSweepPlan = {
  markNoReply: string[]
  followUpDue: boolean
  onHold: boolean
  unansweredCount: number
}

export function computeFollowUpDueAt(action: TouchAction, occurredAt: Date): Date | null {
  if (!(FOLLOW_UP_ACTIONS as readonly string[]).includes(action)) return null
  return new Date(occurredAt.getTime() + FOLLOW_UP_AFTER_DAYS * DAY_MS)
}

function isFollowUpAction(action: TouchAction): boolean {
  return (FOLLOW_UP_ACTIONS as readonly string[]).includes(action)
}

function isReplyOutcome(outcome: TouchOutcome): boolean {
  return (REPLY_OUTCOMES as readonly string[]).includes(outcome)
}

function byOccurredAt(left: SweepTouch, right: SweepTouch): number {
  const diff = left.occurredAt.getTime() - right.occurredAt.getTime()
  return diff !== 0 ? diff : left.id.localeCompare(right.id)
}

export function countUnanswered(touches: readonly SweepTouch[], lastHeldAt: Date | null): number {
  const ordered = [...touches].sort(byOccurredAt)
  let count = 0
  for (let index = ordered.length - 1; index >= 0; index -= 1) {
    const touch = ordered[index]
    if (lastHeldAt && touch.occurredAt.getTime() <= lastHeldAt.getTime()) break
    if (isReplyOutcome(touch.outcome)) break
    if (!isFollowUpAction(touch.action)) continue
    if (touch.outcome === 'no_reply') count += 1
  }
  return count
}

export function hasPendingConnectionRequest(touches: readonly Pick<SweepTouch, 'action' | 'outcome'>[]): boolean {
  return touches.some((touch) => touch.action === 'connection_request' && touch.outcome === 'pending')
}

export function planProspectSweep(input: ProspectSweepInput): ProspectSweepPlan {
  const nowMs = input.now.getTime()
  const empty: ProspectSweepPlan = { markNoReply: [], followUpDue: false, onHold: false, unansweredCount: 0 }
  if (input.currentState === 'converted') return empty
  const isDue = (touch: SweepTouch) => !!touch.followUpDueAt && touch.followUpDueAt.getTime() <= nowMs
  const markNoReply = input.touches
    .filter((touch) => isFollowUpAction(touch.action) && touch.outcome === 'pending' && isDue(touch))
    .map((touch) => touch.id)
  const marked = new Set(markNoReply)
  const projected = input.touches.map((touch) => (marked.has(touch.id) ? { ...touch, outcome: 'no_reply' as const } : touch))
  const unansweredCount = countUnanswered(projected, input.lastHeldAt)
  if (hasPendingConnectionRequest(projected)) {
    return { markNoReply, followUpDue: false, onHold: false, unansweredCount }
  }
  const followUps = projected.filter((touch) => isFollowUpAction(touch.action)).sort(byOccurredAt)
  const lastFollowUp = followUps.length > 0 ? followUps[followUps.length - 1] : null
  const isAfterHold = (touch: SweepTouch) => !input.lastHeldAt || touch.occurredAt.getTime() > input.lastHeldAt.getTime()
  const lastIsUnanswered =
    !!lastFollowUp &&
    (lastFollowUp.outcome === 'pending' || lastFollowUp.outcome === 'no_reply') &&
    isDue(lastFollowUp) &&
    isAfterHold(lastFollowUp)
  const onHold = unansweredCount >= ON_HOLD_AFTER_UNANSWERED && input.currentState !== 'on_hold'
  const followUpDue = !onHold && lastIsUnanswered && input.currentState === 'active'
  return { markNoReply, followUpDue, onHold, unansweredCount }
}
