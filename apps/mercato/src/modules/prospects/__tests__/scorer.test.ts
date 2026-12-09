import {
  CONNECTION_BONUS,
  LADDER_POINTS,
  resolveBand,
  scoreProspect,
  seatTitleMatches,
  industryMatches,
  resolveCountryCode,
  type ScoreInput,
  type ScoringVersion,
} from '../lib/scorer'
import type { ConnectionStrength, WarmthLevel } from '../data/constants'

const NOW = new Date('2026-11-30T12:00:00Z')
const OWNER = '00000000-0000-4000-8000-000000000001'
const COLLEAGUE = '00000000-0000-4000-8000-000000000002'

const version: ScoringVersion = {
  id: 'version-1',
  industries: ['logistics', 'freight forwarding', '3PL'],
  sizeMin: 200,
  sizeMax: 2000,
  geographies: ['DE', 'AT', 'CH', 'PL'],
  targetSeats: [
    { title: 'COO', priority: 1 },
    { title: 'Head of Operations', priority: 2 },
    { title: 'CTO', priority: 3 },
  ],
  triggers: [
    { key: 'trigger:new_coo', maxAgeDays: 120 },
    { key: 'trigger:fleet_expansion', maxAgeDays: 180 },
  ],
  weights: { fit: 40, warmth: 30, timing: 30 },
  bandThresholds: { hot: 70, warm: 45 },
}

function daysAgo(days: number): string {
  return new Date(NOW.getTime() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

function input(overrides: Partial<ScoreInput> = {}): ScoreInput {
  return {
    version,
    company: { industry: 'Logistics', headcount: 640, country: 'de' },
    seatTitle: 'COO',
    ladder: null,
    ownerUserId: OWNER,
    connections: [],
    triggerFacts: [],
    outreachState: 'active',
    now: NOW,
    ...overrides,
  }
}

describe('prospect scorer — fit', () => {
  it('awards every fit criterion for a perfect match', () => {
    const result = scoreProspect(input())
    expect(result.fit).toBe(100)
    expect(result.breakdown.fit.map((criterion) => criterion.status)).toEqual(['match', 'match', 'match', 'match'])
  })

  it('marks missing data as unknown with zero points', () => {
    const result = scoreProspect(input({ company: { industry: null, headcount: null, country: null }, seatTitle: null }))
    expect(result.fit).toBe(0)
    expect(result.breakdown.fit.every((criterion) => criterion.status === 'unknown' && criterion.points === 0)).toBe(true)
  })

  it.each([
    [200, 30, 'match'],
    [2000, 30, 'match'],
    [160, 15, 'partial'],
    [2400, 15, 'partial'],
    [159, 0, 'miss'],
    [2401, 0, 'miss'],
  ])('headcount %i scores %i (%s)', (headcount, points, status) => {
    const result = scoreProspect(input({ company: { industry: 'logistics', headcount, country: 'DE' } }))
    const criterion = result.breakdown.fit.find((entry) => entry.key === 'headcount')
    expect(criterion?.points).toBe(points)
    expect(criterion?.status).toBe(status)
  })

  it('scores the seat by target-seat priority', () => {
    const coo = scoreProspect(input({ seatTitle: 'Chief Operating Officer & COO' }))
    const head = scoreProspect(input({ seatTitle: 'Head of Operations' }))
    const cto = scoreProspect(input({ seatTitle: 'CTO' }))
    const other = scoreProspect(input({ seatTitle: 'Marketing Director' }))
    const seatPoints = (result: ReturnType<typeof scoreProspect>) => result.breakdown.fit.find((entry) => entry.key === 'seat')?.points
    expect(seatPoints(coo)).toBe(20)
    expect(seatPoints(head)).toBe(16)
    expect(seatPoints(cto)).toBe(12)
    expect(seatPoints(other)).toBe(0)
  })

  it('misses industry and country outside the strategy', () => {
    const result = scoreProspect(input({ company: { industry: 'banking', headcount: 640, country: 'FR' } }))
    expect(result.breakdown.fit.find((entry) => entry.key === 'industry')?.status).toBe('miss')
    expect(result.breakdown.fit.find((entry) => entry.key === 'hq_country')?.status).toBe('miss')
    expect(result.fit).toBe(50)
  })

  it('matches seat titles on whole words only', () => {
    expect(seatTitleMatches('Group COO', 'COO')).toBe(true)
    expect(seatTitleMatches('Cooperation lead', 'COO')).toBe(false)
  })

  it('matches seat titles that combine remits or spell out the abbreviation', () => {
    expect(seatTitleMatches('Head of Strategy & Operations', 'Head of Operations')).toBe(true)
    expect(seatTitleMatches('Head of Operations and Strategy', 'Head of Operations')).toBe(true)
    expect(seatTitleMatches('Chief Operating Officer', 'COO')).toBe(true)
    expect(seatTitleMatches('Chief Technology Officer (CTO)', 'CTO')).toBe(true)
    expect(seatTitleMatches('Head of Ops', 'Head of Operations')).toBe(true)
    expect(seatTitleMatches('Head of Operations', 'COO')).toBe(false)
    expect(seatTitleMatches('Head of Sales', 'Head of Operations')).toBe(false)
    expect(seatTitleMatches('Operations Manager', 'Head of Operations')).toBe(false)
  })

  it('reads a country code from free-text research facts', () => {
    expect(resolveCountryCode('DE')).toBe('DE')
    expect(resolveCountryCode('Germany; the company is based in Sehnde.')).toBe('DE')
    expect(resolveCountryCode('Headquartered in Vienna, Austria')).toBe('AT')
    expect(resolveCountryCode('Schweiz')).toBe('CH')
    expect(resolveCountryCode('Poland (Poznań)')).toBe('PL')
    expect(resolveCountryCode('United Kingdom')).toBe('GB')
    expect(resolveCountryCode('Atlantis')).toBe('ATLANTIS')
    expect(resolveCountryCode(null)).toBeNull()
    const result = scoreProspect(input({ company: { industry: 'logistics', headcount: 640, country: 'Germany; based in Sehnde' } }))
    expect(result.breakdown.fit.find((entry) => entry.key === 'hq_country')?.status).toBe('match')
  })

  it('matches an industry mentioned inside a longer description', () => {
    expect(industryMatches('Food logistics and road freight transport', 'logistics')).toBe(true)
    expect(industryMatches('International freight forwarder', 'freight forwarding')).toBe(true)
    expect(industryMatches('Third-party logistics (3PL)', '3pl')).toBe(true)
    expect(industryMatches('Contract logistics provider', '3pl')).toBe(false)
    expect(industryMatches('Retail banking', 'logistics')).toBe(false)
    const result = scoreProspect(
      input({ company: { industry: 'Food logistics and road freight transport', headcount: 450, country: 'DE' }, seatTitle: 'Head of Strategy & Operations' }),
    )
    expect(result.breakdown.fit.find((entry) => entry.key === 'industry')?.status).toBe('match')
    expect(result.breakdown.fit.find((entry) => entry.key === 'seat')?.points).toBeGreaterThan(0)
  })
})

describe('prospect scorer — warmth', () => {
  it.each(Object.entries(LADDER_POINTS))('ladder %s gives %i points', (level, points) => {
    const result = scoreProspect(input({ ladder: level as WarmthLevel }))
    expect(result.warmth).toBe(points)
    expect(result.warmthDerived).toBe(false)
  })

  it.each([
    ['knows_well', 'ally'],
    ['knows', 'acquaintance'],
    ['met', 'connected'],
  ])('derives %s from the owner connection as %s', (strength, level) => {
    const result = scoreProspect(input({ connections: [{ userId: OWNER, strength: strength as ConnectionStrength }] }))
    expect(result.warmthLevel).toBe(level)
    expect(result.warmthDerived).toBe(true)
    expect(result.warmth).toBe(Math.min(100, LADDER_POINTS[level as WarmthLevel] + CONNECTION_BONUS[strength as ConnectionStrength]))
  })

  it('derives cold without connections', () => {
    const result = scoreProspect(input())
    expect(result.warmthLevel).toBe('cold')
    expect(result.warmth).toBe(10)
  })

  it('adds the best connection of any team member and caps at 100', () => {
    const colleague = scoreProspect(input({ ladder: 'acquaintance', connections: [{ userId: COLLEAGUE, strength: 'met' }] }))
    expect(colleague.warmth).toBe(60)
    const capped = scoreProspect(input({ ladder: 'advocate', connections: [{ userId: COLLEAGUE, strength: 'knows_well' }] }))
    expect(capped.warmth).toBe(100)
  })

  it('lets the owner ladder decision override the derived warmth', () => {
    const result = scoreProspect(input({ ladder: 'cold', connections: [{ userId: OWNER, strength: 'knows_well' }] }))
    expect(result.warmthLevel).toBe('cold')
    expect(result.warmth).toBe(25)
  })
})

describe('prospect scorer — timing', () => {
  it('decays linearly with trigger age and takes the maximum', () => {
    const result = scoreProspect(
      input({
        triggerFacts: [
          { key: 'trigger:new_coo', observedAt: daysAgo(30) },
          { key: 'trigger:fleet_expansion', observedAt: daysAgo(90) },
        ],
      }),
    )
    expect(result.breakdown.timing.find((entry) => entry.key === 'trigger:new_coo')?.points).toBe(75)
    expect(result.breakdown.timing.find((entry) => entry.key === 'trigger:fleet_expansion')?.points).toBe(50)
    expect(result.timing).toBe(75)
  })

  it.each([
    [0, 100],
    [60, 50],
    [120, 0],
    [400, 0],
  ])('trigger %i days old scores %i', (age, points) => {
    const result = scoreProspect(input({ triggerFacts: [{ key: 'trigger:new_coo', observedAt: daysAgo(age) }] }))
    expect(result.timing).toBe(points)
  })

  it('ignores trigger facts not listed in the strategy and scores 0 without triggers', () => {
    expect(scoreProspect(input({ triggerFacts: [{ key: 'trigger:funding_round', observedAt: daysAgo(1) }] })).timing).toBe(0)
    expect(scoreProspect(input()).timing).toBe(0)
  })

  it('matches strategy trigger keys with or without the trigger: prefix', () => {
    const plain = { ...version, triggers: [{ key: 'new_coo', maxAgeDays: 100 }] }
    const result = scoreProspect(input({ version: plain, triggerFacts: [{ key: 'trigger:new_coo', observedAt: daysAgo(10) }] }))
    expect(result.timing).toBe(90)
  })
})

describe('prospect scorer — weighted score and band', () => {
  it('weights the sub-scores and rounds', () => {
    const result = scoreProspect(
      input({ ladder: 'acquaintance', triggerFacts: [{ key: 'trigger:new_coo', observedAt: daysAgo(41) }] }),
    )
    expect(result.fit).toBe(100)
    expect(result.warmth).toBe(55)
    expect(result.timing).toBe(66)
    expect(result.weighted).toBe(Math.round((100 * 40 + 55 * 30 + 66 * 30) / 100))
    expect(result.band).toBe('hot')
  })

  it.each([
    [70, 'hot'],
    [69, 'warm'],
    [45, 'warm'],
    [44, 'nurture'],
    [0, 'nurture'],
  ])('weighted %i is %s', (weighted, band) => {
    expect(resolveBand(weighted, { hot: 70, warm: 45 })).toBe(band)
  })
})

describe('prospect scorer — next action', () => {
  it.each([
    ['advocate', 'ask_for_call'],
    ['ally', 'ask_for_call'],
    ['acquaintance', 'dm'],
    ['connected', 'dm'],
    ['cold', 'connect'],
  ])('ladder %s → %s', (ladder, action) => {
    expect(scoreProspect(input({ ladder: ladder as WarmthLevel })).nextAction).toBe(action)
  })

  it('asks for an intro via the colleague when the owner is cold', () => {
    const result = scoreProspect(input({ connections: [{ userId: COLLEAGUE, strength: 'knows' }] }))
    expect(result.warmthLevel).toBe('cold')
    expect(result.nextAction).toBe('ask_for_intro')
    expect(result.introUserId).toBe(COLLEAGUE)
  })

  it('picks the strongest colleague for the intro', () => {
    const third = '00000000-0000-4000-8000-000000000003'
    const result = scoreProspect(
      input({
        connections: [
          { userId: COLLEAGUE, strength: 'met' },
          { userId: third, strength: 'knows_well' },
        ],
      }),
    )
    expect(result.introUserId).toBe(third)
  })

  it('does not ask for an intro when the owner has a connection', () => {
    const result = scoreProspect(
      input({ connections: [{ userId: OWNER, strength: 'met' }, { userId: COLLEAGUE, strength: 'knows_well' }] }),
    )
    expect(result.nextAction).toBe('dm')
  })

  it.each(['on_hold', 'awaiting_connection'] as const)('returns none while %s', (state) => {
    const result = scoreProspect(input({ ladder: 'ally', outreachState: state }))
    expect(result.nextAction).toBe('none')
    expect(result.introUserId).toBeNull()
  })
})
