import { expect, test } from '@playwright/test'
import { apiRequest, getAuthToken } from '@open-mercato/core/helpers/integration/api'
import { login } from '@open-mercato/core/helpers/integration/auth'
import {
  FACTS_API,
  PROSPECTS_API,
  addCompany,
  cleanupFixture,
  createFixture,
  createPublishedStrategy,
  daysAgo,
  setSeatOk,
} from './helpers'

test.describe('TC-BIZDEV-PR-009: work list UI', () => {
  test('ranks prospects by score and shows Likely facts in the To confirm tab', async ({ page, request }) => {
    test.slow()
    const token = await getAuthToken(request, 'admin')
    const fixture = createFixture()
    try {
      const { strategyId } = await createPublishedStrategy(request, token, fixture, {
        name: `TC Work list ${fixture.stamp}`,
      })
      const strong = await addCompany(request, token, fixture, {
        strategyId,
        name: `TC Strong ${fixture.stamp}`,
        domain: `tc-strong-${fixture.stamp}.example`,
        industry: 'logistics',
        country: 'DE',
        headcount: 900,
      })
      const weak = await addCompany(request, token, fixture, {
        strategyId,
        name: `TC Weak ${fixture.stamp}`,
        domain: `tc-weak-${fixture.stamp}.example`,
      })
      const strongSeat = await setSeatOk(request, token, fixture, {
        customerCompanyId: strong.customerCompanyId,
        strategyId,
        rank: 1,
        seatTitle: 'COO',
        firstName: 'Stella',
        lastName: `Strong${fixture.stamp}`,
      })
      const warmth = await apiRequest(request, 'POST', `${PROSPECTS_API}/${strongSeat.prospectId}/warmth`, { token, data: { warmthLevel: 'ally' } })
      expect(warmth.status()).toBe(200)
      const trigger = await apiRequest(request, 'POST', FACTS_API, {
        token,
        data: {
          customerCompanyId: strong.customerCompanyId,
          strategyId,
          key: 'trigger:new_coo',
          value: 'New COO appointed',
          sourceUrl: `https://tc-strong-${fixture.stamp}.example/news`,
          observedAt: daysAgo(1),
        },
      })
      expect(trigger.status()).toBe(201)
      await setSeatOk(request, token, fixture, {
        customerCompanyId: weak.customerCompanyId,
        strategyId,
        rank: 1,
        seatTitle: 'Office manager',
        firstName: 'Walt',
        lastName: `Weak${fixture.stamp}`,
      })
      const likely = await apiRequest(request, 'POST', FACTS_API, {
        token,
        data: {
          customerCompanyId: weak.customerCompanyId,
          strategyId,
          key: 'headcount',
          value: '350',
          sourceUrl: `https://tc-weak-${fixture.stamp}.example/about`,
          observedAt: daysAgo(5),
          confidence: 0.4,
          agentRunId: `tc-run-${fixture.stamp}`,
        },
      })
      expect(likely.status()).toBe(201)

      await login(page, 'admin')
      await page.goto('/backend/prospects/work-list', { waitUntil: 'commit' })
      const list = page.getByTestId('prospects-work-list')
      await expect(list).toBeVisible({ timeout: 20_000 })
      const strongRow = list.getByRole('row').filter({ hasText: `Strong${fixture.stamp}` })
      const weakRow = list.getByRole('row').filter({ hasText: `Weak${fixture.stamp}` })
      await expect(strongRow).toBeVisible({ timeout: 20_000 })
      await expect(weakRow).toBeVisible()
      const rows = await list.getByRole('row').allInnerTexts()
      const strongIndex = rows.findIndex((text) => text.includes(`Strong${fixture.stamp}`))
      const weakIndex = rows.findIndex((text) => text.includes(`Weak${fixture.stamp}`))
      expect(strongIndex).toBeGreaterThanOrEqual(0)
      expect(strongIndex).toBeLessThan(weakIndex)
      await expect(strongRow).toContainText('Hot')

      await page.getByRole('tab', { name: 'To confirm' }).click()
      const factRow = list.getByRole('row').filter({ hasText: `TC Weak ${fixture.stamp}` })
      await expect(factRow).toBeVisible({ timeout: 20_000 })
      await expect(factRow).toContainText('Likely')
      await expect(factRow).toContainText('350')
    } finally {
      await cleanupFixture(request, token, fixture)
    }
  })
})
