import type { DraftChannel, NextAction, TouchAction, TouchChannel } from '../data/constants'

export type ChannelLimit = {
  body: number
  subject: number | null
}

export const CHANNEL_LIMITS: Record<DraftChannel, ChannelLimit> = {
  linkedin_connection_note: { body: 299, subject: null },
  linkedin_dm: { body: 1000, subject: null },
  email: { body: 1500, subject: 120 },
  intro_request: { body: 600, subject: null },
}

export const BODY_HARD_MAX = 1500
export const SUBJECT_HARD_MAX = 120

export type TextLimitViolation = {
  field: 'body' | 'subject'
  reason: 'too_long' | 'required' | 'not_allowed'
  count: number
  limit: number
}

export function countCharacters(value: string | null | undefined): number {
  if (!value) return 0
  return Array.from(value).length
}

export function checkChannelText(channel: DraftChannel, body: string, subject: string | null | undefined): TextLimitViolation[] {
  const limit = CHANNEL_LIMITS[channel]
  const violations: TextLimitViolation[] = []
  const bodyCount = countCharacters(body)
  if (bodyCount === 0) violations.push({ field: 'body', reason: 'required', count: 0, limit: limit.body })
  else if (bodyCount > limit.body) violations.push({ field: 'body', reason: 'too_long', count: bodyCount, limit: limit.body })
  const subjectCount = countCharacters(subject ?? null)
  if (limit.subject === null) {
    if (subjectCount > 0) violations.push({ field: 'subject', reason: 'not_allowed', count: subjectCount, limit: 0 })
  } else if (subjectCount === 0) {
    violations.push({ field: 'subject', reason: 'required', count: 0, limit: limit.subject })
  } else if (subjectCount > limit.subject) {
    violations.push({ field: 'subject', reason: 'too_long', count: subjectCount, limit: limit.subject })
  }
  return violations
}

export function channelForNextAction(nextAction: NextAction | string | null | undefined): DraftChannel | null {
  switch (nextAction) {
    case 'connect':
      return 'linkedin_connection_note'
    case 'dm':
    case 'ask_for_call':
      return 'linkedin_dm'
    case 'ask_for_intro':
      return 'intro_request'
    default:
      return null
  }
}

export function allowedChannelsForNextAction(nextAction: NextAction | string | null | undefined): DraftChannel[] {
  if (nextAction === 'ask_for_call') return ['linkedin_dm', 'email']
  const channel = channelForNextAction(nextAction)
  return channel ? [channel] : []
}

export function touchDefaultsForDraft(channel: DraftChannel): { channel: TouchChannel; action: TouchAction } {
  switch (channel) {
    case 'linkedin_connection_note':
      return { channel: 'linkedin', action: 'connection_request' }
    case 'linkedin_dm':
      return { channel: 'linkedin', action: 'message' }
    case 'email':
      return { channel: 'email', action: 'message' }
    case 'intro_request':
      return { channel: 'linkedin', action: 'intro_request' }
  }
}
