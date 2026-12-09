import {
  buildFunnelCards,
  computeKpis,
  detectStageMoves,
  groupByStage,
  summarizeStrategy,
  type CockpitCompany,
  type CockpitData,
  type CockpitProspect,
  type CockpitRun,
  type CockpitStrategy,
} from '../lib/cockpitModel'

function company(id: string, researchStatus: string, name = `Company ${id}`): CockpitCompany {
  return {
    profileId: `profile-${id}`,
    customerCompanyId: id,
    name,
    domain: `${id}.example`,
    researchStatus,
    source: 'scout',
    discoveryReason: null,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
  }
}

function prospect(id: string, companyId: string, overrides: Partial<CockpitProspect> = {}): CockpitProspect {
  return {
    id,
    customerCompanyId: companyId,
    customerPersonId: `person-${id}`,
    personName: `Person ${id}`,
    seatTitle: 'COO',
    seatRole: 'champion',
    score: 50,
    band: 'warm',
    outreachState: 'active',
    draftStatus: null,
    touches: 0,
    updatedAt: '2026-12-01T10:00:00.000Z',
    ...overrides,
  }
}

function run(overrides: Partial<CockpitRun>): CockpitRun {
  return {
    id: 'run-1',
    subjectKind: 'company',
    subjectId: 'c1',
    subjectName: null,
    customerCompanyId: null,
    prospectId: null,
    lastProcess: 'research',
    lastStep: 'researching',
    status: 'running',
    errorMessage: null,
    agentRunId: null,
    workflowInstanceId: null,
    startedAt: null,
    finishedAt: null,
    updatedAt: null,
    ...overrides,
  }
}

function data(overrides: Partial<CockpitData>): CockpitData {
  return { strategies: [], strategyId: 's1', companies: [], prospects: [], drafts: [], runs: [], projects: [], ...overrides }
}

function stageOf(cards: ReturnType<typeof buildFunnelCards>, id: string) {
  return cards.find((card) => card.id === id)?.stage
}

describe('cockpit funnel bucketing', () => {
  it('places companies by research status when no prospect exists yet', () => {
    const cards = buildFunnelCards(
      data({ companies: [company('c1', 'pending'), company('c2', 'researching'), company('c3', 'failed'), company('c4', 'researched')] }),
    )
    expect(stageOf(cards, 'c1')).toBe('found')
    expect(stageOf(cards, 'c2')).toBe('researching')
    expect(stageOf(cards, 'c3')).toBe('researching')
    expect(cards.find((card) => card.id === 'c3')?.researchFailed).toBe(true)
    expect(stageOf(cards, 'c4')).toBe('scored')
    expect(cards.find((card) => card.id === 'c1')?.href).toBe('/backend/prospects/companies/c1')
  })

  it('moves a pending company into researching while a research run is active and flags the agent', () => {
    const cards = buildFunnelCards(
      data({ companies: [company('c1', 'pending')], runs: [run({ customerCompanyId: 'c1', status: 'queued' })] }),
    )
    expect(stageOf(cards, 'c1')).toBe('researching')
    expect(cards[0].agentProcess).toBe('research')
  })

  it('uses the most advanced prospect and links prospect-level stages to the outreach workspace', () => {
    const cards = buildFunnelCards(
      data({
        companies: [company('c1', 'researched'), company('c2', 'researched'), company('c3', 'researched'), company('c4', 'researched')],
        prospects: [
          prospect('p1', 'c1', { band: 'hot', score: 82 }),
          prospect('p2', 'c2', { draftStatus: 'pending_approval' }),
          prospect('p3', 'c2', { band: 'hot', score: 90 }),
          prospect('p4', 'c3', { touches: 1 }),
          prospect('p5', 'c4', { outreachState: 'converted' }),
        ],
      }),
    )
    expect(stageOf(cards, 'c1')).toBe('scored')
    expect(cards.find((card) => card.id === 'c1')?.lead?.score).toBe(82)
    const drafted = cards.find((card) => card.id === 'c2')
    expect(drafted?.stage).toBe('draft_ready')
    expect(drafted?.lead?.prospectId).toBe('p2')
    expect(drafted?.href).toBe('/backend/outreach/prospects/p2')
    expect(drafted?.prospectCount).toBe(2)
    expect(stageOf(cards, 'c3')).toBe('in_outreach')
    expect(stageOf(cards, 'c4')).toBe('converted')
  })

  it('treats a delivery project as converted and keeps advanced stages during a re-research', () => {
    const cards = buildFunnelCards(
      data({
        companies: [company('c1', 'researched'), company('c2', 'researched')],
        prospects: [prospect('p1', 'c1', { draftStatus: 'approved' }), prospect('p2', 'c2', { band: 'hot' })],
        projects: [{ id: 'proj-1', name: 'Rollout', customerCompanyId: 'c1' }],
        runs: [run({ id: 'run-2', customerCompanyId: 'c2', status: 'running' })],
      }),
    )
    expect(stageOf(cards, 'c1')).toBe('converted')
    expect(stageOf(cards, 'c2')).toBe('researching')
  })

  it('groups cards per stage with active agent cards first, then by score', () => {
    const cards = buildFunnelCards(
      data({
        companies: [company('c1', 'researched'), company('c2', 'researched'), company('c3', 'researched')],
        prospects: [prospect('p1', 'c1', { score: 40 }), prospect('p2', 'c2', { score: 70 }), prospect('p3', 'c3', { score: 10 })],
        runs: [run({ lastProcess: 'draft', prospectId: 'p3', status: 'running' })],
      }),
    )
    const grouped = groupByStage(cards)
    expect(grouped.scored.map((card) => card.id)).toEqual(['c3', 'c2', 'c1'])
    expect(grouped.found).toEqual([])
  })
})

describe('cockpit KPIs and moves', () => {
  it('counts the funnel KPIs', () => {
    const input = data({
      companies: [company('c1', 'researched'), company('c2', 'pending'), company('c3', 'researched')],
      prospects: [
        prospect('p1', 'c1', { band: 'hot', draftStatus: 'sent' }),
        prospect('p2', 'c3', { band: 'hot', outreachState: 'converted', touches: 2 }),
      ],
      drafts: [
        {
          id: 'd1',
          prospectId: 'p1',
          customerCompanyId: 'c1',
          personName: null,
          companyName: null,
          channel: 'email',
          subject: null,
          body: 'Hi',
          hookTitle: null,
          ownerName: null,
          viewerMayApprove: true,
          createdAt: null,
          updatedAt: null,
        },
      ],
      projects: [{ id: 'proj-1', name: 'Rollout', customerCompanyId: 'c3' }],
    })
    const kpis = computeKpis(input, buildFunnelCards(input))
    expect(kpis).toEqual({ companies: 3, researched: 2, hot: 2, awaitingApproval: 1, inOutreach: 1, converted: 1 })
  })

  it('detects cards that changed column or appeared, but not on the first load', () => {
    const cards = buildFunnelCards(data({ companies: [company('c1', 'researching'), company('c2', 'pending'), company('c3', 'pending')] }))
    expect(detectStageMoves(new Map(), cards).size).toBe(0)
    const previous = new Map([
      ['c1', 'found' as const],
      ['c2', 'found' as const],
    ])
    expect([...detectStageMoves(previous, cards)].sort()).toEqual(['c1', 'c3'])
  })

  it('summarizes the strategy ICP', () => {
    const strategy: CockpitStrategy = {
      id: 's1',
      name: 'DACH logistics',
      versionId: 'v1',
      versionNumber: 3,
      publishedAt: null,
      segment: '',
      industries: ['logistics', '3pl'],
      geographies: ['DE', 'AT'],
      seatTitles: ['COO', 'Head of Ops', 'CTO', 'CFO'],
      hotThreshold: 75,
      warmThreshold: 50,
      sizeMin: null,
      sizeMax: null,
    }
    expect(summarizeStrategy(strategy)).toEqual({
      segment: 'logistics, 3pl',
      countries: 'DE, AT',
      seats: 'COO, Head of Ops, CTO',
      thresholds: { hot: 75, warm: 50 },
    })
  })
})
