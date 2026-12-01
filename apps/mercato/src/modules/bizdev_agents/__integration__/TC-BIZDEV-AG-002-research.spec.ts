import { expect, test } from '@playwright/test'
import { getAuthToken } from '@open-mercato/core/helpers/integration/api'
import { getTokenScope } from '@open-mercato/core/helpers/integration/generalFixtures'
import { cleanupFixture, createStrategyWithHooks, newFixture } from '../../outreach/__integration__/helpers'
import { AGENT_TEST_TIMEOUT_MS, addCompany, deleteCompanies, deletePeopleOfCompany, listItems, readHistory, startProcess, waitForRun } from './helpers'

type Fact = { key: string; status: string; sourceUrl: string; observedAt: string; origin: string }
type Seat = { rank: number; role: string; customerPersonId: string; origin: string }
type Prospect = { id: string; band: string | null; customerPersonId: string }

test.describe('TC-BIZDEV-AG-002: research', () => {
  test('persists sourced facts (low confidence → Likely), seats 1–3 and scores the prospect', async ({ request }) => {
    test.setTimeout(AGENT_TEST_TIMEOUT_MS)
    const token = await getAuthToken(request, 'admin')
    const { userId } = getTokenScope(token)
    const fixture = newFixture()
    let companyId: string | null = null
    try {
      await createStrategyWithHooks(request, token, fixture)
      companyId = await addCompany(request, token, fixture, {
        name: `TC Research Logistics ${fixture.stamp}`,
        websiteUrl: `https://research-${fixture.stamp}.example.com`,
        industry: 'logistics',
        country: 'DE',
        headcount: 640,
      })
      await startProcess(request, token, `/companies/${companyId}/research`, { strategyId: fixture.strategyId })
      const run = await waitForRun(request, token, { companyId }, { kind: 'company', id: companyId })
      expect(run.status, JSON.stringify(run)).toBe('done')

      const facts = await listItems<Fact>(request, token, `/api/prospects/facts?customerCompanyId=${companyId}&pageSize=50`)
      const agentFacts = facts.filter((fact) => fact.origin === 'agent')
      expect(agentFacts.length).toBeGreaterThanOrEqual(2)
      for (const fact of agentFacts) {
        expect(fact.sourceUrl).toMatch(/^https?:\/\//)
        expect(fact.sourceUrl).not.toContain('linkedin.com')
        expect(fact.observedAt.slice(0, 10) <= new Date().toISOString().slice(0, 10)).toBe(true)
      }
      expect(agentFacts.find((fact) => fact.key === 'fleet_size')?.status).toBe('likely')

      const seats = await listItems<Seat>(request, token, `/api/prospects/seats?customerCompanyId=${companyId}&pageSize=20`)
      expect(seats.map((seat) => seat.rank).sort()).toEqual([1, 2])
      expect(seats.find((seat) => seat.rank === 1)?.role).toBe('champion')

      await expect
        .poll(async () => {
          const prospects = await listItems<Prospect>(request, token, `/api/prospects/prospects?customerCompanyId=${companyId}&pageSize=20`)
          return prospects.filter((prospect) => prospect.band !== null).length
        }, { timeout: 30_000 })
        .toBeGreaterThan(0)

      const history = await readHistory(request, token, { companyId })
      const factRow = history.find((row) => row.commandId === 'prospects.fact.record' && row.actorKind === 'agent')
      expect(factRow).toEqual(expect.objectContaining({ agentId: 'bizdev_agents.company_researcher', onBehalfOfUserId: userId }))
    } finally {
      if (companyId) await deletePeopleOfCompany(request, token, companyId)
      if (companyId) await deleteCompanies(request, token, [companyId])
      await cleanupFixture(request, token, fixture)
    }
  })
})
