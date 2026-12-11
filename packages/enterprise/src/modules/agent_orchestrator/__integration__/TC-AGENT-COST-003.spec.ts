import { expect, test } from '@playwright/test'
import { apiRequest, getAuthToken } from '@open-mercato/core/helpers/integration/api'
import { readJsonSafe } from '@open-mercato/core/helpers/integration/generalFixtures'

/**
 * TC-AGENT-COST-003: process goal, KPIs, list KPI strip and KPI snapshot.
 * Source: .ai/specs/enterprise/agent-orchestrator/2026-12-10-agent-cost-accounting-and-process-kpis.md
 * (Process goals and KPIs; Integration coverage: KPI snapshot API).
 *
 * Self-contained: a disabled definition with a goal, two KPIs and a value model
 * is created here and soft-deleted in `finally`. A new definition has no cases,
 * so every KPI reports `no_data` — the contract under test is the shape, the
 * list summary and the validation, not seeded numbers.
 */

const DEFINITIONS = '/api/agent_orchestrator/processes'

type KpiSummary = { window: string; goal: string | null; kpis: Array<{ id: string; indicator: string; status: string; value: number | null }> }
type Snapshot = {
  window: string
  goal: string | null
  kpis: Array<{ id: string; status: string; target: number; sampleSize: number; series: unknown[] }>
  valueVsCost: { currency: string | null }
  insights: unknown[]
}

test.describe('TC-AGENT-COST-003: process goal and KPIs', () => {
  test('stores a goal and KPIs, summarises them on the list and computes a snapshot', async ({ request }) => {
    const token = await getAuthToken(request, 'admin')
    const goal = 'Answer every warranty claim fairly within two days'
    let definitionId: string | null = null
    try {
      const created = await apiRequest(request, 'POST', DEFINITIONS, {
        token,
        data: {
          name: `TC-AGENT-COST-003 ${Date.now()}`,
          workflowMode: 'single_agent',
          singleAgent: { agentId: 'deals.health_check', onResult: { alwaysAsk: true } },
          enabled: false,
          goal,
          kpis: [
            { id: 'sla', indicator: 'sla_attainment', target: 0.9, warnAt: 0.8, slaHours: 48 },
            { id: 'cost', indicator: 'cost_per_case', target: 50_000, warnAt: 80_000, label: 'AI cost per case' },
          ],
          valueModel: { kind: 'fixed_per_case', amountMinor: 2_500, currency: 'EUR', label: 'Handling cost saved' },
        },
      })
      expect(created.status(), await created.text()).toBe(201)
      definitionId = (await readJsonSafe<{ id?: string }>(created))?.id ?? null
      expect(definitionId).toBeTruthy()

      const listed = await apiRequest(request, 'GET', `${DEFINITIONS}?id=${encodeURIComponent(definitionId!)}`, { token })
      const item = (await readJsonSafe<{ items?: Array<{ kpi_summary?: KpiSummary | null }> }>(listed))?.items?.[0]
      expect(item?.kpi_summary?.goal).toBe(goal)
      expect(item?.kpi_summary?.window).toBe('30d')
      expect(item?.kpi_summary?.kpis.map((kpi) => kpi.id)).toEqual(['sla', 'cost'])
      expect(item?.kpi_summary?.kpis.every((kpi) => kpi.status === 'no_data' && kpi.value === null)).toBe(true)

      const snapshotResponse = await apiRequest(request, 'GET', `${DEFINITIONS}/${definitionId}/kpis?window=7d`, { token })
      expect(snapshotResponse.status(), await snapshotResponse.text()).toBe(200)
      const snapshot = await readJsonSafe<Snapshot>(snapshotResponse)
      expect(snapshot?.window).toBe('7d')
      expect(snapshot?.goal).toBe(goal)
      expect(snapshot?.kpis.map((kpi) => [kpi.id, kpi.status, kpi.sampleSize])).toEqual([
        ['sla', 'no_data', 0],
        ['cost', 'no_data', 0],
      ])
      expect(Array.isArray(snapshot?.insights)).toBe(true)

      const badWindow = await apiRequest(request, 'GET', `${DEFINITIONS}/${definitionId}/kpis?window=1y`, { token })
      expect(badWindow.status()).toBe(400)
    } finally {
      if (definitionId) {
        await apiRequest(request, 'DELETE', `${DEFINITIONS}?id=${encodeURIComponent(definitionId)}`, { token }).catch(() => undefined)
      }
    }
  })

  test('rejects duplicate KPI ids and a value model without its amount', async ({ request }) => {
    const token = await getAuthToken(request, 'admin')
    const base = {
      workflowMode: 'single_agent',
      singleAgent: { agentId: 'deals.health_check', onResult: { alwaysAsk: true } },
      enabled: false,
    }
    const duplicate = await apiRequest(request, 'POST', DEFINITIONS, {
      token,
      data: {
        ...base,
        name: `TC-AGENT-COST-003 dup ${Date.now()}`,
        kpis: [
          { id: 'same', indicator: 'sla_attainment', target: 0.9 },
          { id: 'same', indicator: 'cost_per_case', target: 1 },
        ],
      },
    })
    expect(duplicate.status()).toBe(400)
    const missingAmount = await apiRequest(request, 'POST', DEFINITIONS, {
      token,
      data: { ...base, name: `TC-AGENT-COST-003 value ${Date.now()}`, valueModel: { kind: 'fixed_per_case' } },
    })
    expect(missingAmount.status()).toBe(400)
  })
})
