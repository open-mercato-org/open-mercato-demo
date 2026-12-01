import { sanitizeScoutCompanies } from '../lib/scout'
import { AGGREGATOR_CONFIDENCE_CAP, normalizeFactKey, sanitizeResearch, splitFullName } from '../lib/research'
import { scriptedResearchOutput, scriptedScoutOutput } from '../lib/testDoubles'
import { companyResearchResultSchema, companyScoutResultSchema, type CompanyResearchResult } from '../data/validators'

const TODAY = new Date('2026-11-30T12:00:00Z')

describe('scout output sanitising', () => {
  it('dedupes, drops LinkedIn-only and excluded companies', () => {
    const scripted = companyScoutResultSchema.parse(scriptedScoutOutput({ strategy: { name: 'TC strategy', geographies: ['PL'] } }))
    const result = sanitizeScoutCompanies(scripted.companies, { domains: [], names: [] })
    expect(result.candidates.map((candidate) => candidate.name)).toEqual(['TC Scout Alpha tc-strategy', 'TC Scout Beta tc-strategy'])
    expect(result.dropped.map((entry) => entry.reason).sort()).toEqual(['duplicate', 'no_allowed_source'])
    expect(result.candidates[0]).toEqual(expect.objectContaining({ country: 'PL', domain: 'alpha-tc-strategy.example.com', headcount: 640 }))
    const excluded = sanitizeScoutCompanies(scripted.companies, { domains: ['https://www.alpha-tc-strategy.example.com/'], names: [] })
    expect(excluded.candidates.map((candidate) => candidate.name)).toEqual(['TC Scout Beta tc-strategy'])
  })
})

describe('research output sanitising', () => {
  const result = (patch: Partial<CompanyResearchResult>): CompanyResearchResult => ({ facts: [], seats: [], ...patch })

  it('drops LinkedIn sources and future dates, and caps aggregator confidence', () => {
    const cleaned = sanitizeResearch(
      result({
        facts: [
          { key: 'Fleet Size', value: '120 trucks', sourceUrl: 'https://www.crunchbase.com/x', observedAt: '2026-10-01', confidence: 0.95, quote: 'Fleet: 120' },
          { key: 'industry', value: 'logistics', sourceUrl: 'https://de.linkedin.com/company/x', observedAt: '2026-10-01', confidence: 0.9, quote: 'logistics' },
          { key: 'hq_country', value: 'DE', sourceUrl: 'https://example.com', observedAt: '2027-01-01', confidence: 0.9, quote: 'Berlin' },
          { key: 'trigger:unknown', value: 'x', sourceUrl: 'https://example.com', observedAt: '2026-10-01', confidence: 0.9, quote: 'x' },
          { key: 'trigger:new_coo', value: 'New COO', sourceUrl: 'https://example.com/press', observedAt: '2026-11-10T08:00:00Z', confidence: 0.9, quote: 'appointed COO' },
        ],
      }),
      { today: TODAY, triggerKeys: ['trigger:new_coo'] },
    )
    expect(cleaned.facts).toEqual([
      expect.objectContaining({ key: 'fleet_size', confidence: AGGREGATOR_CONFIDENCE_CAP }),
      expect.objectContaining({ key: 'trigger:new_coo', observedAt: '2026-11-10' }),
    ])
    expect(cleaned.dropped.map((entry) => entry.reason).sort()).toEqual(['invalid_or_future_date', 'source_not_allowed', 'unknown_trigger_key'])
  })

  it('keeps at most three seats with unique consecutive ranks and complete names', () => {
    const seat = (fullName: string, rank: number) => ({ fullName, title: 'COO', publicProfileUrl: null, rank, rationale: 'r', sourceUrl: 'https://example.com/team' })
    const cleaned = sanitizeResearch(result({ seats: [seat('Anna Nowak', 2), seat('Madonna', 1), seat('Ben Ray', 1), seat('Anna Nowak', 3)] }), { today: TODAY })
    expect(cleaned.seats.map((entry) => [entry.rank, entry.firstName, entry.lastName])).toEqual([
      [1, 'Ben', 'Ray'],
      [2, 'Anna', 'Nowak'],
    ])
  })

  it('normalises keys and names', () => {
    expect(normalizeFactKey(' New Warehouse! ')).toBe('new_warehouse')
    expect(normalizeFactKey('trigger:new_coo')).toBe('trigger:new_coo')
    expect(splitFullName('Maria  de la Cruz')).toEqual({ firstName: 'Maria', lastName: 'de la Cruz' })
  })

  it('the scripted test double produces schema-valid output that survives sanitising', () => {
    const raw = companyResearchResultSchema.parse(
      scriptedResearchOutput({ company: { name: 'TC Co', websiteUrl: 'https://tc.example.com' }, factKeys: ['industry', 'trigger:new_coo'] }, TODAY),
    )
    const cleaned = sanitizeResearch(raw, { today: TODAY, triggerKeys: ['trigger:new_coo'] })
    expect(cleaned.facts).toHaveLength(3)
    expect(cleaned.facts.map((fact) => fact.key)).not.toContain('hq_country')
    expect(cleaned.facts.find((fact) => fact.key === 'fleet_size')?.confidence).toBeLessThanOrEqual(AGGREGATOR_CONFIDENCE_CAP)
    expect(cleaned.seats).toHaveLength(2)
  })
})
