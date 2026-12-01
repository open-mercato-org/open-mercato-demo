import { CHANNEL_LIMITS, channelForNextAction, checkChannelText } from '../../outreach/lib/channels'
import { checkLabelledNumbers, formatFigure, type PublishedFigureLike } from '../../outreach/lib/labelledNumbers'
import type { DraftChannel } from '../../outreach/data/constants'
import { messageDraftResultSchema, type MessageDraftResult } from '../data/validators'

export type DrafterFact = { id: string; key: string; value: string; observedAt: string; sourceUrl: string }

export type DrafterHook = {
  id: string
  title: string
  caseSummary: string | null
  publishedCaseUrl: string | null
  messageTemplate: string | null
  figures: PublishedFigureLike[]
}

export type DrafterInput = {
  prospectId: string
  person: { name: string | null; seat: string | null }
  company: { name: string | null }
  warmthLevel: string | null
  nextAction: string
  channel: DraftChannel
  limits: { body: number; subject: number | null }
  hook: { id: string; title: string; caseSummary: string | null; publishedCaseUrl: string | null; template: string | null; figures: string[] }
  matchReason: string
  facts: Array<{ id: string; key: string; value: string; observedAt: string }>
  repair: { previousSubject: string | null; previousBody: string; error: string } | null
}

export type DraftViolationCode =
  | 'invalid_output'
  | 'text_limit'
  | 'subject_required'
  | 'facts_required'
  | 'unlabelled_number'
  | 'placeholder_left'

export type DraftValidation =
  | { ok: true; draft: { subject: string | null; body: string; factsUsed: string[] } }
  | { ok: false; code: DraftViolationCode; message: string }

const PLACEHOLDER_PATTERN = /\{\{[^}]*\}\}|\[(?:first ?name|last ?name|name|company|title|your name)\]|<(?:name|company)>/i

export function resolveDraftChannel(nextAction: string | null | undefined): DraftChannel | null {
  return channelForNextAction(nextAction ?? null)
}

export function buildDrafterInput(params: {
  prospectId: string
  personName: string | null
  seatTitle: string | null
  companyName: string | null
  warmthLevel: string | null
  nextAction: string
  channel: DraftChannel
  hook: DrafterHook
  matchReason: string
  facts: readonly DrafterFact[]
}): DrafterInput {
  const limit = CHANNEL_LIMITS[params.channel]
  return {
    prospectId: params.prospectId,
    person: { name: params.personName, seat: params.seatTitle },
    company: { name: params.companyName },
    warmthLevel: params.warmthLevel,
    nextAction: params.nextAction,
    channel: params.channel,
    limits: { body: limit.body, subject: limit.subject },
    hook: {
      id: params.hook.id,
      title: params.hook.title,
      caseSummary: params.hook.caseSummary,
      publishedCaseUrl: params.hook.publishedCaseUrl,
      template: params.hook.messageTemplate,
      figures: params.hook.figures.map((figure) => `${figure.label ?? figure.key}: ${formatFigure(figure)}`),
    },
    matchReason: params.matchReason,
    facts: params.facts.map((fact) => ({ id: fact.id, key: fact.key, value: fact.value, observedAt: fact.observedAt })),
    repair: null,
  }
}

export function buildRepairInput(input: DrafterInput, previous: { subject: string | null; body: string }, error: string): DrafterInput {
  return { ...input, repair: { previousSubject: previous.subject, previousBody: previous.body, error } }
}

export function parseDraftResult(raw: unknown): MessageDraftResult | null {
  const parsed = messageDraftResultSchema.safeParse(raw ?? null)
  return parsed.success ? parsed.data : null
}

export function validateDraft(params: {
  result: unknown
  channel: DraftChannel
  figures: readonly PublishedFigureLike[]
  confirmedFactIds: readonly string[]
}): DraftValidation {
  const draft = parseDraftResult(params.result)
  if (!draft) return { ok: false, code: 'invalid_output', message: 'The drafter returned no usable message.' }
  const limit = CHANNEL_LIMITS[params.channel]
  const body = draft.body.trim()
  const subject = limit.subject === null ? null : draft.subject?.trim() || null
  if (limit.subject !== null && !subject) {
    return { ok: false, code: 'subject_required', message: `A subject line is required for the ${params.channel} channel.` }
  }
  const violations = checkChannelText(params.channel, body, subject)
  if (violations.length > 0) {
    const first = violations[0]
    return {
      ok: false,
      code: 'text_limit',
      message: `The ${first.field} has ${first.count} characters; the limit for the ${params.channel} channel is ${first.limit}. Shorten it.`,
    }
  }
  if (PLACEHOLDER_PATTERN.test(body) || (subject !== null && PLACEHOLDER_PATTERN.test(subject))) {
    return { ok: false, code: 'placeholder_left', message: 'The message still contains a placeholder. Write the final text.' }
  }
  const confirmed = new Set(params.confirmedFactIds)
  const factsUsed = Array.from(new Set(draft.factsUsed.filter((id) => confirmed.has(id))))
  if (factsUsed.length === 0) {
    return { ok: false, code: 'facts_required', message: 'List at least one of the given confirmed fact ids in factsUsed.' }
  }
  const numbers = checkLabelledNumbers([subject, body], params.figures)
  if (!numbers.ok) {
    const offender = numbers.offenders[0]
    const allowed = numbers.allowed.length > 0 ? numbers.allowed.join(', ') : 'none'
    return {
      ok: false,
      code: 'unlabelled_number',
      message: `"${offender.token}" is not a published figure of this hook. Use only these figures: ${allowed}. Remove every other number.`,
    }
  }
  return { ok: true, draft: { subject, body, factsUsed } }
}
