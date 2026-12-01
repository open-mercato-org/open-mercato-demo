import { handleDealWon, isBizdevDeal, planProjectFromDeal, planTeam, type DealWonDeps, type WonDealSnapshot } from '../lib/dealWon'
import { DEFAULT_TEMPLATE_ITEMS } from '../data/constants'

const PIPELINE_ID = '11111111-1111-4111-8111-111111111111'
const OTHER_PIPELINE_ID = '22222222-2222-4222-8222-222222222222'
const OWNER_ID = '55555555-5555-4555-8555-555555555555'
const OPERATOR_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const MANAGER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

function deal(overrides: Partial<WonDealSnapshot> = {}): WonDealSnapshot {
  return {
    id: 'deal-1',
    title: 'Lead — Acme / Ada',
    pipelineId: PIPELINE_ID,
    ownerUserId: OWNER_ID,
    companyIds: ['company-1'],
    personIds: ['person-1'],
    wonDate: '2026-12-01',
    ...overrides,
  }
}

function createDeps(options: { deal?: WonDealSnapshot | null; lifecycle?: string | null; config?: boolean } = {}) {
  const projects = new Map<string, string>()
  const deps: DealWonDeps = {
    loadPipelineConfig: jest.fn(async () => (options.config === false ? null : { pipelineId: PIPELINE_ID, leadStageId: OWNER_ID })),
    loadDeal: jest.fn(async () => (options.deal === undefined ? deal() : options.deal)),
    readCompanyLifecycle: jest.fn(async () => options.lifecycle ?? 'opportunity'),
    setCompanyLifecycle: jest.fn(async () => {}),
    findProjectIdForDeal: jest.fn(async (dealId: string) => projects.get(dealId) ?? null),
    createProjectFromDeal: jest.fn(async (dealId: string) => {
      const id = `project-${projects.size + 1}`
      projects.set(dealId, id)
      return id
    }),
  }
  return deps
}

describe('handleDealWon', () => {
  it('turns a won BizDev deal into an account and a project', async () => {
    const deps = createDeps()
    const result = await handleDealWon(deps, 'deal-1')
    expect(result).toEqual({ outcome: 'created', projectId: 'project-1', accountUpdated: true })
    expect(deps.setCompanyLifecycle).toHaveBeenCalledWith('company-1', 'customer')
    expect(deps.createProjectFromDeal).toHaveBeenCalledWith('deal-1')
  })

  it('is idempotent for a repeated won event', async () => {
    const deps = createDeps()
    await handleDealWon(deps, 'deal-1')
    const second = await handleDealWon(deps, 'deal-1')
    expect(second.outcome).toBe('already_exists')
    expect(second.projectId).toBe('project-1')
    expect(deps.createProjectFromDeal).toHaveBeenCalledTimes(1)
  })

  it('ignores deals won in another pipeline', async () => {
    const deps = createDeps({ deal: deal({ pipelineId: OTHER_PIPELINE_ID }) })
    const result = await handleDealWon(deps, 'deal-1')
    expect(result.outcome).toBe('skipped_other_pipeline')
    expect(deps.setCompanyLifecycle).not.toHaveBeenCalled()
    expect(deps.createProjectFromDeal).not.toHaveBeenCalled()
  })

  it('ignores deals without a pipeline and does nothing without a configured BizDev pipeline', async () => {
    const noPipeline = createDeps({ deal: deal({ pipelineId: null }) })
    expect((await handleDealWon(noPipeline, 'deal-1')).outcome).toBe('skipped_other_pipeline')
    const noConfig = createDeps({ config: false })
    expect((await handleDealWon(noConfig, 'deal-1')).outcome).toBe('skipped_no_config')
    expect(noConfig.loadDeal).not.toHaveBeenCalled()
  })

  it('does not rewrite a company that is already a customer and skips missing deals', async () => {
    const deps = createDeps({ lifecycle: 'customer' })
    const result = await handleDealWon(deps, 'deal-1')
    expect(result.accountUpdated).toBe(false)
    expect(deps.setCompanyLifecycle).not.toHaveBeenCalled()
    const missing = createDeps({ deal: null })
    expect((await handleDealWon(missing, 'deal-1')).outcome).toBe('skipped_missing_deal')
  })

  it('matches the BizDev pipeline by stored id only', () => {
    expect(isBizdevDeal({ pipelineId: PIPELINE_ID }, { pipelineId: PIPELINE_ID, leadStageId: OWNER_ID })).toBe(true)
    expect(isBizdevDeal({ pipelineId: PIPELINE_ID }, null)).toBe(false)
  })
})

describe('project plan from a won deal', () => {
  it('builds the team with the owner as lead and optional operator and manager', () => {
    expect(planTeam(OWNER_ID, null)).toEqual([{ userId: OWNER_ID, role: 'lead' }])
    expect(planTeam(OWNER_ID, { operatorUserId: OPERATOR_ID, managerUserId: MANAGER_ID })).toEqual([
      { userId: OWNER_ID, role: 'lead' },
      { userId: OPERATOR_ID, role: 'member' },
      { userId: MANAGER_ID, role: 'sponsor' },
    ])
    expect(planTeam(OWNER_ID, { operatorUserId: OWNER_ID, managerUserId: null })).toEqual([{ userId: OWNER_ID, role: 'lead' }])
    expect(planTeam(null, { managerUserId: MANAGER_ID })).toEqual([{ userId: MANAGER_ID, role: 'sponsor' }])
  })

  it('plans name, links, start date and milestones from the default template', () => {
    const plan = planProjectFromDeal({
      deal: deal(),
      companyName: 'Acme Logistics',
      templateItems: DEFAULT_TEMPLATE_ITEMS,
      teamHint: { operatorUserId: OPERATOR_ID, managerUserId: MANAGER_ID },
    })
    expect(plan.name).toBe('Pilot — Acme Logistics')
    expect(plan.customerCompanyId).toBe('company-1')
    expect(plan.customerPersonId).toBe('person-1')
    expect(plan.startDate).toBe('2026-12-01')
    expect(plan.members).toHaveLength(3)
    expect(plan.milestones.map((milestone) => milestone.dueDate)).toEqual(['2026-12-08', '2026-12-22', '2027-01-30', '2027-03-01'])
  })

  it('falls back to the deal title and honors an explicit start date', () => {
    const plan = planProjectFromDeal({
      deal: deal({ companyIds: [] }),
      companyName: null,
      startDate: '2027-01-01',
      templateItems: DEFAULT_TEMPLATE_ITEMS,
      teamHint: null,
    })
    expect(plan.name).toBe('Pilot — Lead — Acme / Ada')
    expect(plan.customerCompanyId).toBeNull()
    expect(plan.milestones[0].dueDate).toBe('2027-01-08')
  })
})
