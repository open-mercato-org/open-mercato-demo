import type { Band, ConnectionStrength, NextAction, OutreachState, WarmthLevel } from '../data/constants'

export type ScoringTargetSeat = {
  title: string
  priority: number
}

export type ScoringTrigger = {
  key: string
  label?: string | null
  maxAgeDays: number
}

export type ScoringVersion = {
  id: string | null
  industries: string[]
  sizeMin: number | null
  sizeMax: number | null
  geographies: string[]
  targetSeats: ScoringTargetSeat[]
  triggers: ScoringTrigger[]
  weights: { fit: number; warmth: number; timing: number }
  bandThresholds: { hot: number; warm: number }
}

export type ScoringConnection = {
  userId: string
  strength: ConnectionStrength
  source?: string | null
}

export type ScoringTriggerFact = {
  key: string
  observedAt: string | Date
}

export type ScoreInput = {
  version: ScoringVersion
  company: {
    industry: string | null
    headcount: number | null
    country: string | null
  }
  seatTitle: string | null
  ladder: WarmthLevel | null
  ownerUserId: string | null
  connections: ScoringConnection[]
  triggerFacts: ScoringTriggerFact[]
  outreachState: OutreachState | null
  now: Date
}

export type CriterionStatus = 'match' | 'partial' | 'miss' | 'unknown'

export type ScoreCriterion = {
  key: string
  points: number
  maxPoints: number
  status: CriterionStatus
  actual: string | number | null
  expected: string | null
}

export type ScoreBreakdown = {
  fit: ScoreCriterion[]
  warmth: ScoreCriterion[]
  timing: ScoreCriterion[]
  warmthLevel: WarmthLevel
  warmthDerived: boolean
  ownerStrength: ConnectionStrength | null
  bestConnection: { userId: string; strength: ConnectionStrength; source: string | null } | null
  introUserId: string | null
  weights: { fit: number; warmth: number; timing: number }
  bandThresholds: { hot: number; warm: number }
}

export type ScoreResult = {
  fit: number
  warmth: number
  timing: number
  weighted: number
  band: Band
  nextAction: NextAction
  introUserId: string | null
  warmthLevel: WarmthLevel
  warmthDerived: boolean
  breakdown: ScoreBreakdown
}

export type ProspectScorer = {
  score: (input: ScoreInput) => ScoreResult
}

export const FIT_POINTS = { industry: 30, headcount: 30, headcountNear: 15, country: 20, seat: 20 } as const
export const HEADCOUNT_TOLERANCE = 0.2
export const LADDER_POINTS: Record<WarmthLevel, number> = {
  advocate: 100,
  ally: 80,
  acquaintance: 55,
  connected: 35,
  cold: 10,
}
export const CONNECTION_BONUS: Record<ConnectionStrength, number> = { knows_well: 15, knows: 10, met: 5 }
export const STRENGTH_RANK: Record<ConnectionStrength, number> = { knows_well: 3, knows: 2, met: 1 }
export const DERIVED_LADDER: Record<ConnectionStrength, WarmthLevel> = {
  knows_well: 'ally',
  knows: 'acquaintance',
  met: 'connected',
}

const DAY_MS = 24 * 60 * 60 * 1000

export function normalizeText(value: string | null | undefined): string {
  if (typeof value !== 'string') return ''
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

export function strengthRank(strength: ConnectionStrength | null | undefined): number {
  return strength ? STRENGTH_RANK[strength] ?? 0 : 0
}

export function strongestConnection<T extends { strength: ConnectionStrength }>(connections: readonly T[]): T | null {
  let best: T | null = null
  for (const connection of connections) {
    if (!best || strengthRank(connection.strength) > strengthRank(best.strength)) best = connection
  }
  return best
}

export function deriveWarmthLevel(ownerStrength: ConnectionStrength | null): WarmthLevel {
  return ownerStrength ? DERIVED_LADDER[ownerStrength] : 'cold'
}

export function ageInDays(observedAt: string | Date, now: Date): number | null {
  const date = observedAt instanceof Date ? observedAt : new Date(observedAt)
  if (Number.isNaN(date.getTime())) return null
  return Math.max(0, Math.floor((now.getTime() - date.getTime()) / DAY_MS))
}

function scoreIndustry(version: ScoringVersion, industry: string | null): ScoreCriterion {
  const expected = version.industries.join(', ')
  const actual = industry && industry.trim() ? industry.trim() : null
  if (!actual) return { key: 'industry', points: 0, maxPoints: FIT_POINTS.industry, status: 'unknown', actual: null, expected }
  const normalized = normalizeText(actual)
  const matched = version.industries.some((entry) => normalizeText(entry) === normalized)
  return {
    key: 'industry',
    points: matched ? FIT_POINTS.industry : 0,
    maxPoints: FIT_POINTS.industry,
    status: matched ? 'match' : 'miss',
    actual,
    expected,
  }
}

function scoreHeadcount(version: ScoringVersion, headcount: number | null): ScoreCriterion {
  const min = version.sizeMin
  const max = version.sizeMax
  const expected = `${min ?? '–'}–${max ?? '–'}`
  if (headcount === null || !Number.isFinite(headcount)) {
    return { key: 'headcount', points: 0, maxPoints: FIT_POINTS.headcount, status: 'unknown', actual: null, expected }
  }
  const lower = min ?? Number.NEGATIVE_INFINITY
  const upper = max ?? Number.POSITIVE_INFINITY
  if (headcount >= lower && headcount <= upper) {
    return { key: 'headcount', points: FIT_POINTS.headcount, maxPoints: FIT_POINTS.headcount, status: 'match', actual: headcount, expected }
  }
  const nearLower = min === null ? Number.NEGATIVE_INFINITY : min * (1 - HEADCOUNT_TOLERANCE)
  const nearUpper = max === null ? Number.POSITIVE_INFINITY : max * (1 + HEADCOUNT_TOLERANCE)
  if (headcount >= nearLower && headcount <= nearUpper) {
    return { key: 'headcount', points: FIT_POINTS.headcountNear, maxPoints: FIT_POINTS.headcount, status: 'partial', actual: headcount, expected }
  }
  return { key: 'headcount', points: 0, maxPoints: FIT_POINTS.headcount, status: 'miss', actual: headcount, expected }
}

function scoreCountry(version: ScoringVersion, country: string | null): ScoreCriterion {
  const expected = version.geographies.join(', ')
  const actual = country && country.trim() ? country.trim().toUpperCase() : null
  if (!actual) return { key: 'hq_country', points: 0, maxPoints: FIT_POINTS.country, status: 'unknown', actual: null, expected }
  const matched = version.geographies.some((entry) => entry.trim().toUpperCase() === actual)
  return {
    key: 'hq_country',
    points: matched ? FIT_POINTS.country : 0,
    maxPoints: FIT_POINTS.country,
    status: matched ? 'match' : 'miss',
    actual,
    expected,
  }
}

export function seatTitleMatches(seatTitle: string, targetTitle: string): boolean {
  const seat = normalizeText(seatTitle)
  const target = normalizeText(targetTitle)
  if (!seat || !target) return false
  if (seat === target) return true
  return ` ${seat} `.includes(` ${target} `)
}

function clampPriority(priority: number): number {
  if (!Number.isFinite(priority)) return 5
  return Math.min(5, Math.max(1, Math.round(priority)))
}

function scoreSeat(version: ScoringVersion, seatTitle: string | null): ScoreCriterion {
  const expected = version.targetSeats.map((seat) => seat.title).join(', ')
  const actual = seatTitle && seatTitle.trim() ? seatTitle.trim() : null
  if (!actual) return { key: 'seat', points: 0, maxPoints: FIT_POINTS.seat, status: 'unknown', actual: null, expected }
  let bestPriority: number | null = null
  for (const target of version.targetSeats) {
    if (!seatTitleMatches(actual, target.title)) continue
    const priority = clampPriority(target.priority)
    if (bestPriority === null || priority < bestPriority) bestPriority = priority
  }
  if (bestPriority === null) {
    return { key: 'seat', points: 0, maxPoints: FIT_POINTS.seat, status: 'miss', actual, expected }
  }
  const points = Math.round((FIT_POINTS.seat * (6 - bestPriority)) / 5)
  return {
    key: 'seat',
    points,
    maxPoints: FIT_POINTS.seat,
    status: points === FIT_POINTS.seat ? 'match' : 'partial',
    actual,
    expected,
  }
}

export function triggerKeysMatch(factKey: string, triggerKey: string): boolean {
  const strip = (value: string) => value.trim().toLowerCase().replace(/^trigger:/, '')
  return strip(factKey) === strip(triggerKey)
}

function scoreTriggers(version: ScoringVersion, facts: ScoringTriggerFact[], now: Date): ScoreCriterion[] {
  return version.triggers.map((trigger) => {
    const maxAge = Math.max(1, trigger.maxAgeDays)
    let best: { points: number; age: number } | null = null
    for (const fact of facts) {
      if (!triggerKeysMatch(fact.key, trigger.key)) continue
      const age = ageInDays(fact.observedAt, now)
      if (age === null) continue
      const points = Math.round(100 * Math.max(0, 1 - age / maxAge))
      if (!best || points > best.points) best = { points, age }
    }
    if (!best) {
      return { key: trigger.key, points: 0, maxPoints: 100, status: 'unknown', actual: null, expected: `≤ ${maxAge}d` }
    }
    return {
      key: trigger.key,
      points: best.points,
      maxPoints: 100,
      status: best.points >= 100 ? 'match' : best.points > 0 ? 'partial' : 'miss',
      actual: best.age,
      expected: `≤ ${maxAge}d`,
    }
  })
}

export function resolveBand(weighted: number, thresholds: { hot: number; warm: number }): Band {
  if (weighted >= thresholds.hot) return 'hot'
  if (weighted >= thresholds.warm) return 'warm'
  return 'nurture'
}

export function resolveNextAction(params: {
  warmthLevel: WarmthLevel
  outreachState: OutreachState | null
  colleagueConnection: ScoringConnection | null
}): { nextAction: NextAction; introUserId: string | null } {
  if (params.outreachState === 'on_hold' || params.outreachState === 'awaiting_connection') {
    return { nextAction: 'none', introUserId: null }
  }
  if (params.warmthLevel === 'advocate' || params.warmthLevel === 'ally') {
    return { nextAction: 'ask_for_call', introUserId: null }
  }
  if (params.warmthLevel === 'cold' && params.colleagueConnection) {
    return { nextAction: 'ask_for_intro', introUserId: params.colleagueConnection.userId }
  }
  if (params.warmthLevel === 'acquaintance' || params.warmthLevel === 'connected') {
    return { nextAction: 'dm', introUserId: null }
  }
  return { nextAction: 'connect', introUserId: null }
}

function sumPoints(criteria: ScoreCriterion[]): number {
  return criteria.reduce((total, criterion) => total + criterion.points, 0)
}

export function scoreProspect(input: ScoreInput): ScoreResult {
  const { version } = input
  const fitCriteria = [
    scoreIndustry(version, input.company.industry),
    scoreHeadcount(version, input.company.headcount),
    scoreCountry(version, input.company.country),
    scoreSeat(version, input.seatTitle),
  ]
  const fit = Math.min(100, sumPoints(fitCriteria))

  const ownerConnections = input.ownerUserId
    ? input.connections.filter((connection) => connection.userId === input.ownerUserId)
    : []
  const colleagueConnections = input.ownerUserId
    ? input.connections.filter((connection) => connection.userId !== input.ownerUserId)
    : input.connections
  const ownerBest = strongestConnection(ownerConnections)
  const colleagueBest = strongestConnection(colleagueConnections)
  const teamBest = strongestConnection(input.connections)

  const warmthDerived = input.ladder === null
  const warmthLevel = input.ladder ?? deriveWarmthLevel(ownerBest?.strength ?? null)
  const ladderPoints = LADDER_POINTS[warmthLevel]
  const bonus = teamBest ? CONNECTION_BONUS[teamBest.strength] : 0
  const warmthCriteria: ScoreCriterion[] = [
    {
      key: 'ladder',
      points: ladderPoints,
      maxPoints: 100,
      status: warmthDerived ? 'partial' : 'match',
      actual: warmthLevel,
      expected: null,
    },
    {
      key: 'team_connection',
      points: bonus,
      maxPoints: CONNECTION_BONUS.knows_well,
      status: teamBest ? 'match' : 'unknown',
      actual: teamBest?.strength ?? null,
      expected: null,
    },
  ]
  const warmth = Math.min(100, ladderPoints + bonus)

  const timingCriteria = scoreTriggers(version, input.triggerFacts, input.now)
  const timing = timingCriteria.reduce((best, criterion) => Math.max(best, criterion.points), 0)

  const weights = version.weights
  const weighted = Math.round((fit * weights.fit + warmth * weights.warmth + timing * weights.timing) / 100)
  const band = resolveBand(weighted, version.bandThresholds)
  const { nextAction, introUserId } = resolveNextAction({
    warmthLevel,
    outreachState: input.outreachState,
    colleagueConnection: colleagueBest,
  })

  return {
    fit,
    warmth,
    timing,
    weighted,
    band,
    nextAction,
    introUserId,
    warmthLevel,
    warmthDerived,
    breakdown: {
      fit: fitCriteria,
      warmth: warmthCriteria,
      timing: timingCriteria,
      warmthLevel,
      warmthDerived,
      ownerStrength: ownerBest?.strength ?? null,
      bestConnection: teamBest
        ? { userId: teamBest.userId, strength: teamBest.strength, source: teamBest.source ?? null }
        : null,
      introUserId,
      weights: { ...weights },
      bandThresholds: { ...version.bandThresholds },
    },
  }
}

export function createProspectScorer(): ProspectScorer {
  return { score: scoreProspect }
}
