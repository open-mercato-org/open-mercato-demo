import { expect, test } from '@playwright/test'
import { apiRequest, getAuthToken } from '@open-mercato/core/helpers/integration/api'
import { readJsonSafe } from '@open-mercato/core/helpers/integration/generalFixtures'

/**
 * TC-AGENT-COST-001: cost statistics API.
 * Source: .ai/specs/enterprise/agent-orchestrator/2026-12-10-agent-cost-accounting-and-process-kpis.md
 * (Cost statistics; Integration coverage: cost-stats API).
 *
 * Read-only and independent of seeded data: every grouping answers with the
 * same totals shape (zero runs is a valid answer), percentiles never invert,
 * and invalid queries are rejected. Nothing is created, so nothing is cleaned up.
 */

const COST_STATS = '/api/agent_orchestrator/cost-stats'

type Totals = {
  runs: number
  totalMicros: number
  p50Micros: number | null
  p95Micros: number | null
  p99Micros: number | null
  unpricedRuns: number
}
type CostStats = { window: string; groupBy: string; currency: string; totals: Totals; previousTotals: Totals; groups: Array<Totals & { key: string }> }

test.describe('TC-AGENT-COST-001: cost statistics', () => {
  test('answers every grouping with consistent totals and ordered percentiles', async ({ request }) => {
    const token = await getAuthToken(request, 'admin')
    for (const groupBy of ['agent', 'process', 'model', 'day']) {
      const response = await apiRequest(request, 'GET', `${COST_STATS}?window=30d&groupBy=${groupBy}`, { token })
      expect(response.status(), await response.text()).toBe(200)
      const body = await readJsonSafe<CostStats>(response)
      expect(body?.groupBy).toBe(groupBy)
      expect(body?.window).toBe('30d')
      expect(body?.currency).toBe('USD')
      const totals = body!.totals
      expect(totals.runs).toBeGreaterThanOrEqual(0)
      expect(totals.unpricedRuns).toBeLessThanOrEqual(totals.runs)
      if (totals.p50Micros != null && totals.p95Micros != null && totals.p99Micros != null) {
        expect(totals.p50Micros).toBeLessThanOrEqual(totals.p95Micros)
        expect(totals.p95Micros).toBeLessThanOrEqual(totals.p99Micros)
      }
      const groupedRuns = body!.groups.reduce((sum, group) => sum + group.runs, 0)
      expect(groupedRuns, 'groups partition the window').toBe(totals.runs)
    }
  })

  test('rejects an unknown window, grouping or process id', async ({ request }) => {
    const token = await getAuthToken(request, 'admin')
    for (const query of ['window=1y', 'groupBy=tenant', 'processDefinitionId=not-a-uuid']) {
      const response = await apiRequest(request, 'GET', `${COST_STATS}?${query}`, { token })
      expect(response.status(), query).toBe(400)
    }
  })

  test('requires authentication', async ({ request }) => {
    const response = await request.get(COST_STATS)
    expect([401, 403]).toContain(response.status())
  })
})
