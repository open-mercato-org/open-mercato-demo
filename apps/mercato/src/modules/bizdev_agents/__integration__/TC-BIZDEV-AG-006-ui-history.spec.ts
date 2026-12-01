import { expect, test } from '@playwright/test'
import { getAuthToken } from '@open-mercato/core/helpers/integration/api'
import { login } from '@open-mercato/core/helpers/integration/auth'
import { cleanupFixture, createStrategyWithHooks, newFixture } from '../../outreach/__integration__/helpers'
import { AGENT_TEST_TIMEOUT_MS, createChampion, deleteCompanies, startProcess, waitForRun } from './helpers'

test.describe('TC-BIZDEV-AG-006: pipeline stepper and Pipeline history tab', () => {
  test('the person tab shows the stepper and Agent and Person rows', async ({ page, request }) => {
    test.setTimeout(AGENT_TEST_TIMEOUT_MS)
    const token = await getAuthToken(request, 'admin')
    const fixture = newFixture()
    const prospectIds: string[] = []
    const companyIds: string[] = []
    try {
      await createStrategyWithHooks(request, token, fixture)
      const champion = await createChampion(request, token, fixture, `TC History Logistics ${fixture.stamp}`)
      prospectIds.push(champion.prospectId)
      companyIds.push(champion.companyId)
      await startProcess(request, token, `/prospects/${champion.prospectId}/draft`)
      const run = await waitForRun(request, token, { prospectIds: champion.prospectId }, { kind: 'prospect', id: champion.prospectId })
      expect(run.status, JSON.stringify(run)).toBe('done')

      await login(page, 'admin')
      await page.goto(`/backend/customers/people/${encodeURIComponent(champion.personId)}`, { waitUntil: 'commit' })
      await page.waitForLoadState('domcontentloaded')
      await page.getByRole('tab', { name: /Pipeline history|bizdev_agents\.tab\.title/ }).click()
      const tab = page.getByTestId('bizdev-pipeline-tab')
      await expect(tab).toBeVisible()
      const stepper = tab.getByTestId('bizdev-pipeline-stepper')
      await expect(stepper.locator('[data-step="draft"]')).toHaveAttribute('data-state', 'done')
      await expect(stepper.locator('[data-step="approval"]')).toHaveAttribute('data-state', 'current')
      const history = tab.getByTestId('bizdev-pipeline-history')
      await expect(history.locator('[data-actor-kind="agent"]').first()).toBeVisible()
      await expect(history.locator('[data-actor-kind="person"]').first()).toBeVisible()
      await expect(history.getByText(/Agent message_drafter/).first()).toBeVisible()
    } finally {
      await cleanupFixture(request, token, fixture, prospectIds)
      await deleteCompanies(request, token, companyIds)
    }
  })
})
