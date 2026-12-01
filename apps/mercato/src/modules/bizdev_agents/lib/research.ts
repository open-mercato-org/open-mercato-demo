import { AGENT_BUDGETS } from '../data/constants'
import { companyResearchResultSchema, type CompanyResearchResult, type ResearchFact, type ResearchSeat } from '../data/validators'
import { isAggregatorUrl, isAllowedSourceUrl, isHttpUrl } from './urls'

export const AGGREGATOR_CONFIDENCE_CAP = 0.69

const FACT_KEY_PATTERN = /^[a-z0-9_]+(?:[.:][a-z0-9_]+)*$/

export type CleanFact = {
  key: string
  value: string
  sourceUrl: string
  observedAt: string
  confidence: number
  quote: string
}

export type CleanSeat = {
  rank: number
  title: string
  firstName: string
  lastName: string
  profileUrl: string | null
  rationale: string
  sourceUrl: string
}

export type ResearchSanitizeResult = {
  facts: CleanFact[]
  seats: CleanSeat[]
  dropped: Array<{ kind: 'fact' | 'seat'; label: string; reason: string }>
}

export function parseResearchResult(raw: unknown): CompanyResearchResult {
  const parsed = companyResearchResultSchema.safeParse(raw ?? {})
  return parsed.success ? parsed.data : { facts: [], seats: [] }
}

export function normalizeFactKey(raw: string): string | null {
  const key = raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/[^a-z0-9_.:]/g, '')
    .replace(/_+/g, '_')
    .replace(/^[_.:]+|[_.:]+$/g, '')
  return key && FACT_KEY_PATTERN.test(key) ? key : null
}

export function normalizeObservedAt(raw: string, today: Date): string | null {
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(raw.trim())
  if (!match) return null
  const date = new Date(`${match[1]}T00:00:00Z`)
  if (Number.isNaN(date.getTime())) return null
  const todayKey = today.toISOString().slice(0, 10)
  return match[1] > todayKey ? null : match[1]
}

export function splitFullName(fullName: string): { firstName: string; lastName: string } | null {
  const parts = fullName.trim().replace(/\s+/g, ' ').split(' ').filter(Boolean)
  if (parts.length < 2) return null
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') }
}

function cleanFact(fact: ResearchFact, today: Date, triggerKeys: ReadonlySet<string>): CleanFact | { reason: string } {
  if (!isAllowedSourceUrl(fact.sourceUrl)) return { reason: 'source_not_allowed' }
  const observedAt = normalizeObservedAt(fact.observedAt, today)
  if (!observedAt) return { reason: 'invalid_or_future_date' }
  const normalizedKey = normalizeFactKey(fact.key)
  if (!normalizedKey) return { reason: 'invalid_key' }
  const key = normalizedKey.startsWith('trigger:') && !triggerKeys.has(normalizedKey) ? null : normalizedKey
  if (!key) return { reason: 'unknown_trigger_key' }
  const value = fact.value.trim()
  const quote = fact.quote.trim()
  if (!value || !quote) return { reason: 'empty_value_or_quote' }
  const rawConfidence = Number.isFinite(fact.confidence) ? Math.min(1, Math.max(0, fact.confidence)) : 0
  const confidence = isAggregatorUrl(fact.sourceUrl) ? Math.min(rawConfidence, AGGREGATOR_CONFIDENCE_CAP) : rawConfidence
  return { key, value, sourceUrl: fact.sourceUrl.trim(), observedAt, confidence, quote }
}

function cleanSeat(seat: ResearchSeat): Omit<CleanSeat, 'rank'> | { reason: string } {
  if (!isAllowedSourceUrl(seat.sourceUrl)) return { reason: 'source_not_allowed' }
  const name = splitFullName(seat.fullName)
  if (!name) return { reason: 'incomplete_name' }
  const title = seat.title.trim()
  if (!title) return { reason: 'empty_title' }
  return {
    title,
    firstName: name.firstName,
    lastName: name.lastName,
    profileUrl: isHttpUrl(seat.publicProfileUrl) ? seat.publicProfileUrl.trim() : null,
    rationale: seat.rationale.trim(),
    sourceUrl: seat.sourceUrl.trim(),
  }
}

export function sanitizeResearch(
  result: CompanyResearchResult,
  options: { today?: Date; triggerKeys?: readonly string[] } = {},
): ResearchSanitizeResult {
  const today = options.today ?? new Date()
  const triggerKeys = new Set((options.triggerKeys ?? []).map((key) => normalizeFactKey(key)).filter((key): key is string => !!key))
  const dropped: ResearchSanitizeResult['dropped'] = []
  const byKey = new Map<string, CleanFact>()
  for (const fact of result.facts.slice(0, AGENT_BUDGETS.researcher.maxFacts)) {
    const cleaned = cleanFact(fact, today, triggerKeys)
    if ('reason' in cleaned) {
      dropped.push({ kind: 'fact', label: fact.key, reason: cleaned.reason })
      continue
    }
    const existing = byKey.get(cleaned.key)
    if (!existing || existing.confidence < cleaned.confidence) byKey.set(cleaned.key, cleaned)
  }
  const ranked = [...result.seats].sort((left, right) => left.rank - right.rank)
  const seats: CleanSeat[] = []
  const seenNames = new Set<string>()
  for (const seat of ranked) {
    if (seats.length >= AGENT_BUDGETS.researcher.maxSeats) break
    const cleaned = cleanSeat(seat)
    if ('reason' in cleaned) {
      dropped.push({ kind: 'seat', label: seat.title, reason: cleaned.reason })
      continue
    }
    const nameKey = `${cleaned.firstName} ${cleaned.lastName}`.toLowerCase()
    if (seenNames.has(nameKey)) {
      dropped.push({ kind: 'seat', label: seat.title, reason: 'duplicate_person' })
      continue
    }
    seenNames.add(nameKey)
    seats.push({ ...cleaned, rank: seats.length + 1 })
  }
  return { facts: [...byKey.values()], seats, dropped }
}
