import { expect, test } from '@playwright/test'
import { getAuthToken } from '@open-mercato/core/helpers/integration/api'
import { cleanupFixture, createStrategyWithHooks, newFixture } from '../../outreach/__integration__/helpers'
import { AGENT_TEST_TIMEOUT_MS, createChampion, deleteCompanies, listItems, startProcess, waitForRun } from './helpers'

test.describe('TC-BIZDEV-AG-004: drafter repair loop', () => {
  test('an unlabelled number is repaired once; a second bad draft fails gracefully with Draft failed', async ({ request }) => {
    test.setTimeout(AGENT_TEST_TIMEOUT_MS)
    const token = await getAuthToken(request, 'admin')
    const fixture = newFixture()
    const prospectIds: string[] = []
    const companyIds: string[] = []
    try {
      await createStrategyWithHooks(request, token, fixture)
      const repairable = await createChampion(request, token, fixture, `TC Repairable [repairable] ${fixture.stamp}`)
      const failing = await createChampion(request, token, fixture, `TC Failing [unlabelled] ${fixture.stamp}`)
      prospectIds.push(repairable.prospectId, failing.prospectId)
      companyIds.push(repairable.companyId, failing.companyId)

      await startProcess(request, token, `/prospects/${repairable.prospectId}/draft`)
      const repaired = await waitForRun(request, token, { prospectIds: repairable.prospectId }, { kind: 'prospect', id: repairable.prospectId })
      expect(repaired.status, JSON.stringify(repaired)).toBe('done')
      expect(repaired.details).toEqual(expect.objectContaining({ attempts: 2 }))

      await startProcess(request, token, `/prospects/${failing.prospectId}/draft`)
      const failed = await waitForRun(request, token, { prospectIds: failing.prospectId }, { kind: 'prospect', id: failing.prospectId })
      expect(failed.status, JSON.stringify(failed)).toBe('draft_failed')
      expect(failed.errorMessage).toMatch(/^Draft failed: .*45%/)
      expect(await listItems(request, token, `/api/outreach/drafts?prospectId=${failing.prospectId}&pageSize=10`)).toHaveLength(0)

      const workList = await listItems<{ id: string; _bizdevAgents?: { chip: string | null } }>(request, token, '/api/prospects/work-list?scope=all&pageSize=100')
      const row = workList.find((item) => item.id === failing.prospectId)
      if (row) expect(row._bizdevAgents?.chip).toBe('draft_failed')
    } finally {
      await cleanupFixture(request, token, fixture, prospectIds)
      await deleteCompanies(request, token, companyIds)
    }
  })
})
