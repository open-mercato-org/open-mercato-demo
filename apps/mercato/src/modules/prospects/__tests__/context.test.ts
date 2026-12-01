import { buildMatchContext } from '../lib/context'
import type { ProspectScoringData } from '../lib/scoringData'
import { factRecordSchema, seatSetSchema, takeOverSchema } from '../data/validators'
import type { Prospect } from '../data/entities'

const NOW = new Date('2026-11-30T00:00:00Z')

function data(): ProspectScoringData {
  return {
    prospect: { id: 'p1', strategyId: 's1' } as Prospect,
    company: {
      id: 'c1',
      displayName: 'Acme',
      ownerUserId: null,
      lifecycleStage: 'customer',
      domain: null,
      websiteUrl: null,
      industry: 'Logistics',
      headcount: 300,
      isCustomer: true,
    },
    person: {
      id: 'person-1',
      displayName: 'Jana',
      ownerUserId: null,
      firstName: 'Jana',
      lastName: 'K',
      jobTitle: 'Chief Operating Officer',
      seniority: 'c_level',
      linkedInUrl: null,
      updatedAt: null,
    },
    facts: [
      { id: 'f-old', key: 'headcount', value: '250', observedAt: '2025-01-01', sourceUrl: 'https://a.example', strategyId: null },
      { id: 'f-new', key: 'headcount', value: '640', observedAt: '2026-10-01', sourceUrl: 'https://a.example', strategyId: null },
      { id: 'f-trigger', key: 'trigger:new_coo', value: 'New COO', observedAt: '2026-10-20', sourceUrl: 'https://b.example', strategyId: 's1' },
    ],
    seatTitle: 'COO',
    connections: [],
    resolvedCompany: { industry: 'Logistics', headcount: 640, country: 'DE' },
    triggerFacts: [],
  }
}

describe('match context', () => {
  it('uses the latest confirmed fact per key, ages and trigger list', () => {
    const { context, factIds } = buildMatchContext(data(), 'acquaintance', NOW)
    expect(context.facts.headcount).toEqual({ value: '640', observedAt: '2026-10-01', ageDays: 60 })
    expect(factIds.headcount).toBe('f-new')
    expect(context.triggers).toEqual([{ key: 'trigger:new_coo', ageDays: 41 }])
    expect(context.company).toEqual({ industry: 'Logistics', headcount: 640, country: 'DE', isCustomer: true })
    expect(context.person).toEqual({ seat: 'COO', seniority: 'c_level', warmthLevel: 'acquaintance' })
  })
})

describe('text limits are refused, never truncated', () => {
  it('refuses a fact value over 1000 characters', () => {
    const result = factRecordSchema.safeParse({
      customerCompanyId: '00000000-0000-4000-8000-000000000001',
      key: 'tech.erp',
      value: 'x'.repeat(1001),
      sourceUrl: 'https://example.com',
      observedAt: '2026-11-01',
    })
    expect(result.success).toBe(false)
  })

  it('requires an http(s) source URL and a date', () => {
    const base = {
      customerCompanyId: '00000000-0000-4000-8000-000000000001',
      key: 'industry',
      value: 'Logistics',
      observedAt: '2026-11-01',
    }
    expect(factRecordSchema.safeParse({ ...base, sourceUrl: 'ftp://example.com' }).success).toBe(false)
    expect(factRecordSchema.safeParse({ ...base, sourceUrl: 'https://example.com', observedAt: 'soon' }).success).toBe(false)
    expect(factRecordSchema.safeParse({ ...base, sourceUrl: 'https://example.com' }).success).toBe(true)
  })

  it('refuses a fourth seat rank and over-long reasons', () => {
    const seat = {
      customerCompanyId: '00000000-0000-4000-8000-000000000001',
      strategyId: '00000000-0000-4000-8000-000000000002',
      rank: 4,
      seatTitle: 'COO',
      person: { firstName: 'A', lastName: 'B' },
    }
    expect(seatSetSchema.safeParse(seat).success).toBe(false)
    expect(seatSetSchema.safeParse({ ...seat, rank: 3 }).success).toBe(true)
    expect(takeOverSchema.safeParse({ id: '00000000-0000-4000-8000-000000000003', reason: 'r'.repeat(501) }).success).toBe(false)
  })
})
