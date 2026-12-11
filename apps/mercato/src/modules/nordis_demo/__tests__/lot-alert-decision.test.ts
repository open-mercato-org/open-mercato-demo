import { isDraftComplete, isLotOnHoldEverywhere, isTaskInAnotherOrganization } from '../lib/lotAlertDecision'
import type { NordisLotAlertView } from '../data/validators'

function view(overrides: Partial<NordisLotAlertView>): NordisLotAlertView {
  return {
    alertId: '11111111-1111-4111-8111-111111111111',
    lotNumber: 'L2611-0457',
    status: 'active',
    detectedAt: '2026-12-10T10:00:00.000Z',
    decidedAt: null,
    sku: 'FOAM-PRO65-S',
    lotStatuses: [],
    countries: [],
    claims: [],
    workflow: null,
    milestones: [],
    evidence: null,
    actions: null,
    decisions: null,
    pendingTaskId: null,
    pendingTaskOrganization: null,
    agentRuns: [],
    ...overrides,
  } as NordisLotAlertView
}

describe('lot alert decision helpers', () => {
  it('requires a verdict on every proposal', () => {
    expect(isDraftComplete({})).toBe(false)
    expect(isDraftComplete({ lotBlock: 'approve', qualitySummary: 'reject' })).toBe(false)
    expect(isDraftComplete({ lotBlock: 'approve', qualitySummary: 'reject', labTask: 'approve' })).toBe(true)
  })

  it('detects a task in another organization only when both sides are known', () => {
    expect(isTaskInAnotherOrganization(view({ pendingTaskOrganization: { id: 'org-pl', name: 'Nordis Polska' }, viewerOrganizationId: 'org-ro' }))).toBe(true)
    expect(isTaskInAnotherOrganization(view({ pendingTaskOrganization: { id: 'org-pl', name: 'Nordis Polska' }, viewerOrganizationId: 'org-pl' }))).toBe(false)
    expect(isTaskInAnotherOrganization(view({ pendingTaskOrganization: { id: 'org-pl', name: null }, viewerOrganizationId: null }))).toBe(false)
  })

  it('treats the lot as held only when every warehouse holds it', () => {
    expect(isLotOnHoldEverywhere(view({ lotStatuses: [] }))).toBe(false)
    expect(isLotOnHoldEverywhere(view({ lotStatuses: [{ organizationName: 'PL', status: 'hold' }, { organizationName: 'RO', status: 'available' }] }))).toBe(false)
    expect(isLotOnHoldEverywhere(view({ lotStatuses: [{ organizationName: 'PL', status: 'hold' }, { organizationName: 'RO', status: 'hold' }] }))).toBe(true)
  })
})
