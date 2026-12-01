import { expect, test } from '@playwright/test'
import { apiRequest, getAuthToken } from '@open-mercato/core/helpers/integration/api'
import { login } from '@open-mercato/core/helpers/integration/auth'
import { getCapturedOmEvents, installOmEventCollector } from '@open-mercato/core/helpers/integration/sseEventCollector'
import {
  STRATEGIES_API,
  VERSIONS_API,
  cleanupFixture,
  createFixture,
  createStrategy,
  publishVersion,
  readVersion,
  readVersions,
  type PlaybookFixture,
} from './helpers'

/**
 * TC-BIZDEV-PB-001: create a strategy, publish v1, change the weights in a new draft and publish v2.
 * v1 becomes superseded, the published event is emitted, and invalid weights are refused.
 */
test.describe('TC-BIZDEV-PB-001: strategy versioning and publish', () => {
  test('refuses invalid weights and thresholds on create and draft update', async ({ request }) => {
    const token = await getAuthToken(request, 'admin')
    const fixture: PlaybookFixture = createFixture()
    try {
      const badWeights = await apiRequest(request, 'POST', STRATEGIES_API, {
        token,
        data: { name: `TC bad ${fixture.suffix}`, weights: { fit: 40, warmth: 30, timing: 20 } },
      })
      expect(badWeights.status()).toBe(422)

      const badThresholds = await apiRequest(request, 'POST', STRATEGIES_API, {
        token,
        data: { name: `TC bad ${fixture.suffix}`, bandThresholds: { hot: 40, warm: 60 } },
      })
      expect(badThresholds.status()).toBe(422)

      const tooLong = await apiRequest(request, 'POST', STRATEGIES_API, { token, data: { name: 'x'.repeat(201) } })
      expect(tooLong.status()).toBe(422)

      const { draftVersionId } = await createStrategy(request, token, fixture)
      const badUpdate = await apiRequest(request, 'PUT', VERSIONS_API, {
        token,
        data: { id: draftVersionId, weights: { fit: 50, warmth: 30, timing: 30 } },
      })
      expect(badUpdate.status()).toBe(422)
      const draft = await readVersion(request, token, draftVersionId)
      expect(draft.weights).toEqual({ fit: 40, warmth: 30, timing: 30 })
    } finally {
      await cleanupFixture(request, token, fixture)
    }
  })

  test('publishes v1, then v2 with new weights; v1 is superseded and the event is emitted', async ({ page, request }) => {
    const token = await getAuthToken(request, 'admin')
    const fixture: PlaybookFixture = createFixture()
    try {
      await login(page, 'admin')
      await page.goto('/backend/bizdev/strategies')
      await installOmEventCollector(page)

      const { id: strategyId, draftVersionId: v1Id } = await createStrategy(request, token, fixture)
      const firstPublish = await publishVersion(request, token, v1Id)
      expect(firstPublish.status(), await firstPublish.text()).toBe(200)
      expect((await readVersion(request, token, v1Id)).status).toBe('published')

      const secondDraftOnPublished = await apiRequest(request, 'PUT', VERSIONS_API, {
        token,
        data: { id: v1Id, weights: { fit: 50, warmth: 25, timing: 25 } },
      })
      expect(secondDraftOnPublished.status()).toBe(409)

      const draftResponse = await apiRequest(request, 'POST', `${STRATEGIES_API}/${strategyId}/versions`, { token, data: {} })
      expect(draftResponse.status(), await draftResponse.text()).toBe(201)
      const v2Id = ((await draftResponse.json()) as { version: { id: string; versionNumber: number } }).version.id

      const duplicateDraft = await apiRequest(request, 'POST', `${STRATEGIES_API}/${strategyId}/versions`, { token, data: {} })
      expect(duplicateDraft.status()).toBe(409)

      const unchanged = await publishVersion(request, token, v2Id)
      expect(unchanged.status()).toBe(409)
      expect(((await unchanged.json()) as { code?: string }).code).toBe('no_changes')

      const update = await apiRequest(request, 'PUT', VERSIONS_API, {
        token,
        data: { id: v2Id, weights: { fit: 50, warmth: 25, timing: 25 } },
      })
      expect(update.status(), await update.text()).toBe(200)

      const secondPublish = await publishVersion(request, token, v2Id, 'Fit matters more')
      expect(secondPublish.status(), await secondPublish.text()).toBe(200)
      const published = (await secondPublish.json()) as { previousVersionId: string; changedFields: string[] }
      expect(published.previousVersionId).toBe(v1Id)
      expect(published.changedFields).toEqual(['weights'])

      const versions = await readVersions(request, token, strategyId)
      const byId = new Map(versions.map((version) => [version.id, version]))
      expect(byId.get(v1Id)?.status).toBe('superseded')
      expect(byId.get(v2Id)?.status).toBe('published')
      expect(byId.get(v2Id)?.versionNumber).toBe(2)

      const strategyResponse = await apiRequest(request, 'GET', `${STRATEGIES_API}?ids=${strategyId}&pageSize=1`, { token })
      const strategy = ((await strategyResponse.json()) as { items: Array<{ currentVersionId: string }> }).items[0]
      expect(strategy.currentVersionId).toBe(v2Id)

      await expect
        .poll(async () => {
          const events = await getCapturedOmEvents(page)
          return events.some(
            (event) => event.id === 'bizdev_playbooks.strategy_version.published' && event.payload?.versionId === v2Id,
          )
        }, { timeout: 15_000 })
        .toBe(true)
    } finally {
      await cleanupFixture(request, token, fixture)
    }
  })
})
