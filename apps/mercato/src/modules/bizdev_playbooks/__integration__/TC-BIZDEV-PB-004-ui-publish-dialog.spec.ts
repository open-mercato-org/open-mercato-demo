import { expect, test } from '@playwright/test'
import { apiRequest, getAuthToken } from '@open-mercato/core/helpers/integration/api'
import { login } from '@open-mercato/core/helpers/integration/auth'
import {
  STRATEGIES_API,
  VERSIONS_API,
  cleanupFixture,
  createFixture,
  createStrategy,
  publishVersion,
  type PlaybookFixture,
} from './helpers'

/**
 * TC-BIZDEV-PB-004 (UI): the publish dialog shows the diff of changed fields,
 * and the version selector shows v1 read-only.
 */
test.describe('TC-BIZDEV-PB-004: strategy detail publish dialog and version selector', () => {
  test('shows the weight diff in the publish dialog and v1 as read-only', async ({ page, request }) => {
    test.slow()
    const token = await getAuthToken(request, 'admin')
    const fixture: PlaybookFixture = createFixture()
    try {
      const { id: strategyId, draftVersionId: v1Id } = await createStrategy(request, token, fixture)
      expect((await publishVersion(request, token, v1Id)).status()).toBe(200)
      const draftResponse = await apiRequest(request, 'POST', `${STRATEGIES_API}/${strategyId}/versions`, { token, data: {} })
      expect(draftResponse.status()).toBe(201)
      const v2Id = ((await draftResponse.json()) as { version: { id: string } }).version.id
      const update = await apiRequest(request, 'PUT', VERSIONS_API, {
        token,
        data: { id: v2Id, weights: { fit: 50, warmth: 25, timing: 25 } },
      })
      expect(update.status()).toBe(200)

      await login(page, 'admin')
      await page.goto(`/backend/bizdev/strategies/${strategyId}`)
      await expect(page.getByTestId('bizdev-strategy-detail')).toBeVisible()
      await expect(page.getByTestId('bizdev-weights-sum')).toContainText('100')

      await page.getByTestId('bizdev-open-publish').first().click()
      const dialog = page.getByTestId('bizdev-publish-dialog')
      await expect(dialog).toBeVisible()
      await expect(dialog.getByTestId('bizdev-publish-diff-weights')).toBeVisible()
      await expect(dialog.getByTestId('bizdev-publish-diff-weights')).toContainText('50')
      await expect(dialog.getByTestId('bizdev-publish-diff-segment')).toHaveCount(0)
      await page.keyboard.press('Escape')
      await expect(dialog).toBeHidden()

      await page.getByTestId('bizdev-version-selector').click()
      await page.getByTestId('bizdev-version-option-1').click()
      await expect(page.getByTestId('bizdev-version-readonly')).toBeVisible()
      await expect(page.getByTestId('bizdev-version-field-weights')).toContainText('40')
      await expect(page.getByTestId('bizdev-weights-editor')).toHaveCount(0)
    } finally {
      await cleanupFixture(request, token, fixture)
    }
  })
})
