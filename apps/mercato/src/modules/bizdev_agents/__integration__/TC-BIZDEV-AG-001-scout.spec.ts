import { expect, test } from '@playwright/test'
import { getAuthToken } from '@open-mercato/core/helpers/integration/api'
import { getTokenScope } from '@open-mercato/core/helpers/integration/generalFixtures'
import { cleanupFixture, createStrategyWithHooks, newFixture } from '../../outreach/__integration__/helpers'
import { AGENT_TEST_TIMEOUT_MS, deleteCompanies, listItems, readHistory, startProcess, waitForRun } from './helpers'

type Profile = { customerCompanyId: string; source: string; discoveryReason: string | null; agentRunId: string | null }

test.describe('TC-BIZDEV-AG-001: scout run', () => {
  test('creates companies as source agent with dedupe; the audit actor is the agent on behalf of the manager', async ({ request }) => {
    test.setTimeout(AGENT_TEST_TIMEOUT_MS)
    const token = await getAuthToken(request, 'admin')
    const { userId } = getTokenScope(token)
    const fixture = newFixture()
    const companyIds = new Set<string>()
    try {
      await createStrategyWithHooks(request, token, fixture)
      const strategyId = String(fixture.strategyId)
      await startProcess(request, token, `/strategies/${strategyId}/scout`)
      const run = await waitForRun(request, token, { strategyId }, { kind: 'strategy', id: strategyId })
      expect(run.status, JSON.stringify(run)).toBe('done')
      expect(run.details).toEqual(expect.objectContaining({ added: 2, dropped: 2 }))

      const profiles = await listItems<Profile>(request, token, `/api/prospects/companies?strategyId=${strategyId}&pageSize=50`)
      for (const profile of profiles) companyIds.add(profile.customerCompanyId)
      expect(profiles).toHaveLength(2)
      for (const profile of profiles) {
        expect(profile.source).toBe('agent')
        expect(profile.discoveryReason).toBeTruthy()
        expect(profile.agentRunId).toBeTruthy()
      }

      await startProcess(request, token, `/strategies/${strategyId}/scout`)
      const rerun = await waitForRun(request, token, { strategyId }, { kind: 'strategy', id: strategyId })
      expect(rerun.details).toEqual(expect.objectContaining({ added: 0 }))
      expect(await listItems<Profile>(request, token, `/api/prospects/companies?strategyId=${strategyId}&pageSize=50`)).toHaveLength(2)

      const history = await readHistory(request, token, { companyId: profiles[0].customerCompanyId })
      const added = history.find((row) => row.commandId === 'prospects.company.add')
      expect(added).toEqual(
        expect.objectContaining({ actorKind: 'agent', agentId: 'bizdev_agents.company_scout', onBehalfOfUserId: userId }),
      )
    } finally {
      await deleteCompanies(request, token, companyIds)
      await cleanupFixture(request, token, fixture)
    }
  })
})
