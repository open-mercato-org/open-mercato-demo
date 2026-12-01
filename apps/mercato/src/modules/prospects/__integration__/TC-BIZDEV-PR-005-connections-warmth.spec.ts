import { expect, test } from '@playwright/test'
import { apiRequest, getAuthToken } from '@open-mercato/core/helpers/integration/api'
import { readJsonSafe } from '@open-mercato/core/helpers/integration/generalFixtures'
import {
  CONNECTIONS_API,
  PROSPECTS_API,
  addCompany,
  cleanupFixture,
  connectionsCsv,
  createFixture,
  createPublishedStrategy,
  importConnections,
  readProspect,
  setSeatOk,
} from './helpers'

test.describe('TC-BIZDEV-PR-005: connections import and warmth ladder', () => {
  test('matches a person, derives acquaintance warmth, and the ladder decision wins', async ({ request }) => {
    const token = await getAuthToken(request, 'admin')
    const fixture = createFixture()
    try {
      const { strategyId } = await createPublishedStrategy(request, token, fixture)
      const company = await addCompany(request, token, fixture, {
        strategyId,
        name: `TC Warmth ${fixture.stamp}`,
        domain: `tc-warmth-${fixture.stamp}.example`,
      })
      const profileUrl = `https://www.linkedin.com/in/wanda-warmth-${fixture.stamp}`
      const seat = await setSeatOk(request, token, fixture, {
        customerCompanyId: company.customerCompanyId,
        strategyId,
        rank: 1,
        seatTitle: 'COO',
        firstName: 'Wanda',
        lastName: `Warmth${fixture.stamp}`,
        profileUrl,
      })
      const cold = await readProspect(request, token, seat.prospectId)
      expect(cold.breakdown?.warmthLevel).toBe('cold')

      const result = await importConnections(
        request,
        token,
        fixture,
        connectionsCsv([
          { firstName: 'Wanda', lastName: `Warmth${fixture.stamp}`, url: `https://linkedin.com/in/wanda-warmth-${fixture.stamp}/`, company: 'Somewhere Else', position: 'COO' },
          { firstName: 'Nobody', lastName: `Unmatched${fixture.stamp}`, company: `Unknown ${fixture.stamp}`, position: 'Clerk' },
        ]),
      )
      expect(result.imported).toBe(2)
      expect(result.matched).toBe(1)

      const mine = await apiRequest(request, 'GET', `${CONNECTIONS_API}?scope=mine&customerPersonId=${seat.customerPersonId}&pageSize=10`, { token })
      const mineBody = await readJsonSafe<{ items?: Array<{ strength: string; fullName: string | null }> }>(mine)
      expect(mineBody?.items?.[0]?.strength).toBe('knows')
      expect(JSON.stringify(mineBody)).not.toContain('someone@example.com')

      const derived = await readProspect(request, token, seat.prospectId)
      expect(derived.breakdown?.warmthLevel).toBe('acquaintance')
      expect(derived.breakdown?.warmthDerived).toBe(true)
      expect(derived.warmthScore).toBe(65)
      expect(derived.nextAction).toBe('dm')

      const override = await apiRequest(request, 'POST', `${PROSPECTS_API}/${seat.prospectId}/warmth`, {
        token,
        data: { warmthLevel: 'ally' },
      })
      expect(override.status(), await override.text()).toBe(200)
      const ally = await readProspect(request, token, seat.prospectId)
      expect(ally.warmthLevel).toBe('ally')
      expect(ally.breakdown?.warmthLevel).toBe('ally')
      expect(ally.breakdown?.warmthDerived).toBe(false)
      expect(ally.warmthScore).toBe(90)
      expect(ally.nextAction).toBe('ask_for_call')

      const stale = await apiRequest(request, 'POST', `${PROSPECTS_API}/${seat.prospectId}/warmth`, {
        token,
        data: { warmthLevel: 'cold' },
        headers: { 'x-om-ext-optimistic-lock-expected-updated-at': cold.updatedAt ?? '' },
      })
      expect(stale.status()).toBe(409)
    } finally {
      await cleanupFixture(request, token, fixture)
    }
  })
})
