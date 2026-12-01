const liveEntityIds = new Set<string>()

jest.mock('../lib/customersBridge', () => ({
  loadCustomerEntities: jest.fn(async (_em: unknown, _scope: unknown, ids: string[]) => {
    const result = new Map<string, { id: string }>()
    for (const id of ids) if (liveEntityIds.has(id)) result.set(id, { id })
    return result
  }),
}))

import {
  buildLeadTitle,
  runLeadConversion,
  shouldPromoteToOpportunity,
  type LeadConversionDeps,
  type LeadConversionInput,
} from '../lib/leadConversion'
import handleCallBooked from '../subscribers/call-booked'

const PIPELINE_ID = '11111111-1111-4111-8111-111111111111'
const LEAD_STAGE_ID = '22222222-2222-4222-8222-222222222222'
const PERSON_ID = '33333333-3333-4333-8333-333333333333'
const COMPANY_ID = '44444444-4444-4444-8444-444444444444'
const OWNER_ID = '55555555-5555-4555-8555-555555555555'
const TOUCH_ID = '66666666-6666-4666-8666-666666666666'
const PROSPECT_ID = '77777777-7777-4777-8777-777777777777'
const TENANT_ID = '88888888-8888-4888-8888-888888888888'
const ORG_ID = '99999999-9999-4999-8999-999999999999'

type Store = {
  links: Array<{ id: string; dealId: string; touchId: string | null }>
  deals: string[]
  lifecycle: string | null
}

function createDeps(store: Store, overrides: Partial<LeadConversionDeps> = {}) {
  const deps: LeadConversionDeps = {
    findLinkByTouch: jest.fn(async (touchId: string) => {
      const link = store.links.find((entry) => entry.touchId === touchId)
      return link ? { id: link.id, dealId: link.dealId } : null
    }),
    findLinkByDeal: jest.fn(async (dealId: string) => {
      const link = store.links.find((entry) => entry.dealId === dealId)
      return link ? { id: link.id, dealId: link.dealId } : null
    }),
    loadPipelineConfig: jest.fn(async () => ({ pipelineId: PIPELINE_ID, leadStageId: LEAD_STAGE_ID })),
    reportMissingPipelineConfig: jest.fn(),
    findOpenDealForPerson: jest.fn(async () => null),
    loadDisplayNames: jest.fn(async () => ({ person: 'Ada Lovelace', company: 'Analytical Engines' })),
    createDeal: jest.fn(async () => {
      const id = `deal-${store.deals.length + 1}`
      store.deals.push(id)
      return id
    }),
    createLink: jest.fn(async (link: { dealId: string; prospectId: string | null; touchId: string | null }) => {
      const id = `link-${store.links.length + 1}`
      store.links.push({ id, dealId: link.dealId, touchId: link.touchId })
      return id
    }),
    readCompanyLifecycle: jest.fn(async () => store.lifecycle),
    setCompanyLifecycle: jest.fn(async (_companyId: string, stage: string) => {
      store.lifecycle = stage
    }),
    ...overrides,
  }
  return deps
}

const input: LeadConversionInput = {
  prospectId: PROSPECT_ID,
  personId: PERSON_ID,
  companyId: COMPANY_ID,
  ownerUserId: OWNER_ID,
  touchId: TOUCH_ID,
}

describe('runLeadConversion', () => {
  it('creates a BizDev lead deal with owner, links and lifecycle opportunity', async () => {
    const store: Store = { links: [], deals: [], lifecycle: 'prospect' }
    const deps = createDeps(store)
    const result = await runLeadConversion(deps, input)
    expect(result.outcome).toBe('created_deal')
    expect(deps.createDeal).toHaveBeenCalledWith({
      title: 'Lead — Analytical Engines / Ada Lovelace',
      pipelineId: PIPELINE_ID,
      pipelineStageId: LEAD_STAGE_ID,
      ownerUserId: OWNER_ID,
      personIds: [PERSON_ID],
      companyIds: [COMPANY_ID],
      source: 'bizdev_outreach',
    })
    expect(deps.createLink).toHaveBeenCalledWith({ dealId: 'deal-1', prospectId: PROSPECT_ID, touchId: TOUCH_ID })
    expect(deps.setCompanyLifecycle).toHaveBeenCalledWith(COMPANY_ID, 'opportunity')
    expect(result.lifecycleUpdated).toBe(true)
  })

  it('is idempotent for a repeated booked-call event', async () => {
    const store: Store = { links: [], deals: [], lifecycle: null }
    const deps = createDeps(store)
    const first = await runLeadConversion(deps, input)
    const second = await runLeadConversion(deps, input)
    expect(second.outcome).toBe('already_linked')
    expect(second.dealId).toBe(first.dealId)
    expect(deps.createDeal).toHaveBeenCalledTimes(1)
    expect(deps.createLink).toHaveBeenCalledTimes(1)
    expect(store.deals).toHaveLength(1)
  })

  it('links an existing open deal for the same person and pipeline instead of creating one', async () => {
    const store: Store = { links: [], deals: [], lifecycle: null }
    const deps = createDeps(store, { findOpenDealForPerson: jest.fn(async () => 'existing-deal') })
    const result = await runLeadConversion(deps, { ...input, touchId: null })
    expect(result.outcome).toBe('linked_existing_deal')
    expect(result.dealId).toBe('existing-deal')
    expect(deps.findOpenDealForPerson).toHaveBeenCalledWith(PERSON_ID, PIPELINE_ID)
    expect(deps.createDeal).not.toHaveBeenCalled()
  })

  it('does not create a second link for an open deal that is already linked', async () => {
    const store: Store = { links: [{ id: 'link-a', dealId: 'existing-deal', touchId: 'other-touch' }], deals: [], lifecycle: null }
    const deps = createDeps(store, { findOpenDealForPerson: jest.fn(async () => 'existing-deal') })
    const result = await runLeadConversion(deps, input)
    expect(result.outcome).toBe('already_linked')
    expect(result.leadLinkId).toBe('link-a')
    expect(deps.createLink).not.toHaveBeenCalled()
  })

  it('never demotes a customer company to opportunity', async () => {
    const store: Store = { links: [], deals: [], lifecycle: 'customer' }
    const deps = createDeps(store)
    const result = await runLeadConversion(deps, input)
    expect(result.lifecycleUpdated).toBe(false)
    expect(deps.setCompanyLifecycle).not.toHaveBeenCalled()
  })

  it('reports a missing pipeline config and creates the deal in the default pipeline', async () => {
    const store: Store = { links: [], deals: [], lifecycle: null }
    const deps = createDeps(store, { loadPipelineConfig: jest.fn(async () => null) })
    await runLeadConversion(deps, input)
    expect(deps.reportMissingPipelineConfig).toHaveBeenCalledTimes(1)
    expect(deps.findOpenDealForPerson).toHaveBeenCalledWith(PERSON_ID, null)
    expect(deps.createDeal).toHaveBeenCalledWith(expect.objectContaining({ pipelineId: null, pipelineStageId: null }))
  })

  it('skips the lifecycle update when no company is linked', async () => {
    const store: Store = { links: [], deals: [], lifecycle: null }
    const deps = createDeps(store)
    await runLeadConversion(deps, { ...input, companyId: null })
    expect(deps.readCompanyLifecycle).not.toHaveBeenCalled()
    expect(deps.createDeal).toHaveBeenCalledWith(expect.objectContaining({ companyIds: [] }))
  })
})

describe('lead helpers', () => {
  it('builds a bounded lead title', () => {
    expect(buildLeadTitle({ person: 'Ada', company: null })).toBe('Lead — Ada')
    expect(buildLeadTitle({ person: null, company: null })).toBe('Lead')
    expect(buildLeadTitle({ person: 'x'.repeat(300), company: 'Acme' }).length).toBeLessThanOrEqual(200)
  })

  it('promotes only companies that are not yet opportunity or customer', () => {
    expect(shouldPromoteToOpportunity(null)).toBe(true)
    expect(shouldPromoteToOpportunity('prospect')).toBe(true)
    expect(shouldPromoteToOpportunity('opportunity')).toBe(false)
    expect(shouldPromoteToOpportunity('Customer')).toBe(false)
  })
})

describe('call-booked subscriber', () => {
  function createContainer() {
    const execute = jest.fn(async () => ({ result: { outcome: 'created_deal', dealId: 'deal-1' }, logEntry: null }))
    const container = {
      resolve: jest.fn((name: string) => {
        if (name === 'commandBus') return { execute }
        if (name === 'em') return { fork: () => ({}) }
        throw new Error(`[internal] unexpected ${name}`)
      }),
    }
    return { container, execute }
  }

  const payload = {
    prospectId: PROSPECT_ID,
    personId: PERSON_ID,
    companyId: COMPANY_ID,
    ownerUserId: OWNER_ID,
    touchId: TOUCH_ID,
    tenantId: TENANT_ID,
    organizationId: ORG_ID,
  }

  beforeEach(() => {
    liveEntityIds.clear()
    liveEntityIds.add(PERSON_ID)
    liveEntityIds.add(COMPANY_ID)
  })

  it('skips a booked call whose CRM person was deleted, and drops a deleted company', async () => {
    const { container, execute } = createContainer()
    liveEntityIds.delete(PERSON_ID)
    await handleCallBooked(payload, { resolve: container.resolve, tenantId: TENANT_ID, organizationId: ORG_ID })
    expect(execute).not.toHaveBeenCalled()
    liveEntityIds.add(PERSON_ID)
    liveEntityIds.delete(COMPANY_ID)
    await handleCallBooked(payload, { resolve: container.resolve, tenantId: TENANT_ID, organizationId: ORG_ID })
    const [, options] = execute.mock.calls[0] as unknown as [string, { input: Record<string, unknown> }]
    expect(options.input.companyId).toBeNull()
  })

  it('runs the lead command with the validated payload in a system context', async () => {
    const { container, execute } = createContainer()
    await handleCallBooked(payload, { resolve: container.resolve, tenantId: TENANT_ID, organizationId: ORG_ID })
    expect(execute).toHaveBeenCalledTimes(1)
    const [commandId, options] = execute.mock.calls[0] as unknown as [string, { input: Record<string, unknown>; ctx: Record<string, unknown> }]
    expect(commandId).toBe('delivery_projects.lead.create_from_call')
    expect(options.input).toMatchObject({ personId: PERSON_ID, touchId: TOUCH_ID, tenantId: TENANT_ID, organizationId: ORG_ID })
    expect(options.ctx).toMatchObject({ auth: null, selectedOrganizationId: ORG_ID, systemActor: true })
  })

  it('ignores invalid payloads and payloads from another scope', async () => {
    const { container, execute } = createContainer()
    await handleCallBooked({ ...payload, personId: 'not-a-uuid' }, { resolve: container.resolve })
    await handleCallBooked(payload, { resolve: container.resolve, tenantId: TENANT_ID, organizationId: PERSON_ID })
    expect(execute).not.toHaveBeenCalled()
  })
})
