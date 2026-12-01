import { expect, test } from '@playwright/test'
import { apiRequest, getAuthToken } from '@open-mercato/core/helpers/integration/api'
import { readJsonSafe } from '@open-mercato/core/helpers/integration/generalFixtures'
import {
  FACTS_API,
  WORK_LIST_API,
  addCompany,
  cleanupFixture,
  createFixture,
  createPublishedStrategy,
  daysAgo,
  readProspect,
  setSeatOk,
} from './helpers'

test.describe('TC-BIZDEV-PR-003: Likely fact → confirm → re-score', () => {
  test('an agent fact below the threshold is Likely, listed in To confirm, and confirming re-scores', async ({ request }) => {
    const token = await getAuthToken(request, 'admin')
    const fixture = createFixture()
    try {
      const { strategyId } = await createPublishedStrategy(request, token, fixture)
      const company = await addCompany(request, token, fixture, {
        strategyId,
        name: `TC Facts ${fixture.stamp}`,
        domain: `tc-facts-${fixture.stamp}.example`,
        industry: 'logistics',
        headcount: 500,
      })
      const seat = await setSeatOk(request, token, fixture, {
        customerCompanyId: company.customerCompanyId,
        strategyId,
        rank: 1,
        seatTitle: 'COO',
        firstName: 'Tess',
        lastName: `Facts${fixture.stamp}`,
      })
      const before = await readProspect(request, token, seat.prospectId)
      expect(before.fitScore).toBe(80)

      const recorded = await apiRequest(request, 'POST', FACTS_API, {
        token,
        data: {
          customerCompanyId: company.customerCompanyId,
          strategyId,
          key: 'hq_country',
          value: 'DE',
          sourceUrl: `https://tc-facts-${fixture.stamp}.example/imprint`,
          observedAt: daysAgo(3),
          confidence: 0.55,
          agentRunId: `tc-run-${fixture.stamp}`,
        },
      })
      const recordedBody = await readJsonSafe<{ id: string; status: string }>(recorded)
      expect(recorded.status(), JSON.stringify(recordedBody)).toBe(201)
      expect(recordedBody?.status).toBe('likely')

      const toConfirm = await apiRequest(request, 'GET', `${WORK_LIST_API}?tab=confirm&pageSize=100`, { token })
      const toConfirmBody = await readJsonSafe<{ items?: Array<{ id: string; kind: string }> }>(toConfirm)
      expect(toConfirm.status()).toBe(200)
      expect(toConfirmBody?.items?.some((item) => item.id === recordedBody!.id && item.kind === 'fact')).toBe(true)

      const unchanged = await readProspect(request, token, seat.prospectId)
      expect(unchanged.fitScore).toBe(80)

      const confirm = await apiRequest(request, 'POST', `${FACTS_API}/${recordedBody!.id}/confirm`, { token, data: {} })
      expect(confirm.status(), await confirm.text()).toBe(200)

      const after = await readProspect(request, token, seat.prospectId)
      expect(after.fitScore).toBe(100)
      expect(after.weightedScore).not.toBe(before.weightedScore)

      const again = await apiRequest(request, 'POST', `${FACTS_API}/${recordedBody!.id}/confirm`, { token, data: {} })
      expect(again.status()).toBe(422)

      const confirmedFact = await apiRequest(request, 'POST', FACTS_API, {
        token,
        data: {
          customerCompanyId: company.customerCompanyId,
          key: 'tech.erp',
          value: 'SAP',
          sourceUrl: `https://tc-facts-${fixture.stamp}.example/careers`,
          observedAt: daysAgo(10),
          confidence: 0.9,
          agentRunId: `tc-run-${fixture.stamp}`,
        },
      })
      expect((await readJsonSafe<{ status: string }>(confirmedFact))?.status).toBe('confirmed')

      const reject = await apiRequest(request, 'POST', FACTS_API, {
        token,
        data: {
          customerCompanyId: company.customerCompanyId,
          key: 'tech.wms',
          value: 'Unknown WMS',
          sourceUrl: `https://tc-facts-${fixture.stamp}.example/blog`,
          observedAt: daysAgo(10),
          confidence: 0.2,
          agentRunId: `tc-run-${fixture.stamp}`,
        },
      })
      const rejectId = (await readJsonSafe<{ id: string }>(reject))!.id
      const rejected = await apiRequest(request, 'POST', `${FACTS_API}/${rejectId}/reject`, { token, data: { reason: 'Not verifiable' } })
      expect(rejected.status()).toBe(200)
    } finally {
      await cleanupFixture(request, token, fixture)
    }
  })
})
