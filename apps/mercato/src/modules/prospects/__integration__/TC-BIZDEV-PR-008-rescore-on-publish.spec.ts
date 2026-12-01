import { expect, test } from '@playwright/test'
import { apiRequest, getAuthToken } from '@open-mercato/core/helpers/integration/api'
import { readJsonSafe } from '@open-mercato/core/helpers/integration/generalFixtures'
import { drainIntegrationQueue } from '@open-mercato/core/helpers/integration/queue'
import {
  STRATEGIES_API,
  VERSIONS_API,
  addCompany,
  cleanupFixture,
  createFixture,
  createPublishedStrategy,
  readProspect,
  setSeatOk,
} from './helpers'

test.describe('TC-BIZDEV-PR-008: re-score on strategy version publish', () => {
  test('publishing v2 re-scores the strategy prospects and stamps the new version', async ({ request }) => {
    test.slow()
    const token = await getAuthToken(request, 'admin')
    const fixture = createFixture()
    try {
      const { strategyId, versionId: v1 } = await createPublishedStrategy(request, token, fixture)
      const company = await addCompany(request, token, fixture, {
        strategyId,
        name: `TC Rescore ${fixture.stamp}`,
        domain: `tc-rescore-${fixture.stamp}.example`,
        industry: 'logistics',
        country: 'DE',
        headcount: 700,
      })
      const seat = await setSeatOk(request, token, fixture, {
        customerCompanyId: company.customerCompanyId,
        strategyId,
        rank: 1,
        seatTitle: 'COO',
        firstName: 'Ralf',
        lastName: `Rescore${fixture.stamp}`,
      })
      const before = await readProspect(request, token, seat.prospectId)
      expect(before.strategyVersionId).toBe(v1)
      expect(before.weightedScore).toBe(Math.round((100 * 40 + 10 * 30) / 100))

      const draft = await apiRequest(request, 'POST', `${STRATEGIES_API}/${strategyId}/versions`, { token, data: {} })
      expect(draft.status(), await draft.text()).toBe(201)
      const v2 = (await readJsonSafe<{ version: { id: string } }>(draft))!.version.id
      const update = await apiRequest(request, 'PUT', VERSIONS_API, { token, data: { id: v2, weights: { fit: 30, warmth: 30, timing: 40 } } })
      expect(update.status(), await update.text()).toBe(200)
      const publish = await apiRequest(request, 'POST', `${VERSIONS_API}/${v2}/publish`, { token, data: { changelog: 'Timing matters more' } })
      expect(publish.status(), await publish.text()).toBe(200)

      await expect
        .poll(
          async () => {
            await drainIntegrationQueue('events')
            await drainIntegrationQueue('prospects-rescore')
            return (await readProspect(request, token, seat.prospectId)).strategyVersionId
          },
          { timeout: 45_000, intervals: [1_000, 2_000, 3_000] },
        )
        .toBe(v2)
      const after = await readProspect(request, token, seat.prospectId)
      expect(after.weightedScore).toBe(Math.round((100 * 30 + 10 * 30) / 100))
      expect(after.breakdown).toMatchObject({ weights: { fit: 30, warmth: 30, timing: 40 } })
    } finally {
      await cleanupFixture(request, token, fixture)
    }
  })
})
