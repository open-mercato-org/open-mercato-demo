import { expect, test } from '@playwright/test'
import { apiRequest, getAuthToken } from '@open-mercato/core/helpers/integration/api'
import { cleanupFixture, createStrategyWithHooks, newFixture, readDraft } from '../../outreach/__integration__/helpers'
import { AGENT_TEST_TIMEOUT_MS, createChampion, deleteCompanies, listItems, startProcess, waitForRun } from './helpers'

type Draft = { id: string; status: string; origin: string; hookId: string; hookMatchReason: unknown; factsUsed: string[] }

test.describe('TC-BIZDEV-AG-003: draft process', () => {
  test('a matched hook gives a pending_approval draft with the reason; no hook gives no draft and a No hook fits projection', async ({ request }) => {
    test.setTimeout(AGENT_TEST_TIMEOUT_MS)
    const token = await getAuthToken(request, 'admin')
    const fixture = newFixture()
    const prospectIds: string[] = []
    const companyIds: string[] = []
    try {
      const hooks = await createStrategyWithHooks(request, token, fixture)
      const matched = await createChampion(request, token, fixture, `TC Draft Logistics ${fixture.stamp}`)
      prospectIds.push(matched.prospectId)
      companyIds.push(matched.companyId)

      await startProcess(request, token, `/prospects/${matched.prospectId}/draft`)
      const run = await waitForRun(request, token, { prospectIds: matched.prospectId }, { kind: 'prospect', id: matched.prospectId })
      expect(run.status, JSON.stringify(run)).toBe('done')
      expect(run.matchReason?.hookId).toBe(hooks.hookId)
      const drafts = await listItems<Draft>(request, token, `/api/outreach/drafts?prospectId=${matched.prospectId}&pageSize=10`)
      expect(drafts).toHaveLength(1)
      const draft = await readDraft(request, token, drafts[0].id)
      expect(draft).toEqual(expect.objectContaining({ status: 'pending_approval', origin: 'agent', hookId: hooks.hookId }))
      expect(draft.hookMatchReason).toBeTruthy()

      const blocked = await createChampion(request, token, fixture, `TC NoHook Logistics ${fixture.stamp}`)
      prospectIds.push(blocked.prospectId)
      companyIds.push(blocked.companyId)
      const customer = await apiRequest(request, 'PUT', '/api/customers/companies', {
        token,
        data: { id: blocked.companyId, lifecycleStage: 'customer' },
      })
      expect(customer.ok(), `mark customer: ${customer.status()}`).toBeTruthy()
      await startProcess(request, token, `/prospects/${blocked.prospectId}/draft`)
      const noHook = await waitForRun(request, token, { prospectIds: blocked.prospectId }, { kind: 'prospect', id: blocked.prospectId })
      expect(noHook.status, JSON.stringify(noHook)).toBe('no_hook')
      expect(noHook.matchReason?.summary).toBeTruthy()
      expect(await listItems<Draft>(request, token, `/api/outreach/drafts?prospectId=${blocked.prospectId}&pageSize=10`)).toHaveLength(0)
    } finally {
      await cleanupFixture(request, token, fixture, prospectIds)
      await deleteCompanies(request, token, companyIds)
    }
  })
})
