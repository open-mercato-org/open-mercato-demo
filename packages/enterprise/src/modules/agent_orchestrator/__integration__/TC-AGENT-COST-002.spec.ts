import { expect, test, type APIRequestContext } from '@playwright/test'
import { apiRequest, getAuthToken } from '@open-mercato/core/helpers/integration/api'
import { readJsonSafe } from '@open-mercato/core/helpers/integration/generalFixtures'

/**
 * TC-AGENT-COST-002: model price catalog, overrides and discrepancy review.
 * Source: .ai/specs/enterprise/agent-orchestrator/2026-12-10-agent-cost-accounting-and-process-kpis.md
 * (Pricing catalog; Sync job and review queue; Integration coverage: pricing API).
 *
 * Self-contained: the override is a made-up provider/model created here and
 * retired in `finally`. The sync route is not called — it reaches public
 * catalogs over the network — so discrepancy review is exercised only when the
 * environment already holds one, and its status is restored afterwards.
 */

const MODELS = '/api/agent_orchestrator/pricing/models'
const OVERRIDES = '/api/agent_orchestrator/pricing/overrides'
const HISTORY = '/api/agent_orchestrator/pricing/history'
const DISCREPANCIES = '/api/agent_orchestrator/pricing/discrepancies'
const OPTIMISTIC_LOCK_HEADER = 'x-om-ext-optimistic-lock-expected-updated-at'

type CatalogItem = { key: string; provider: string; model: string; source: string; inputPer1M: string | null; outputPer1M: string | null }
type Catalog = { items: CatalogItem[]; total: number; page: number; pageSize: number; counts: { all: number; available: number; used: number }; providerOptions: string[] }
type Discrepancy = { id: string; status: string; updatedAt: string }

async function retire(request: APIRequestContext, token: string, id: string | null) {
  if (!id) return
  await apiRequest(request, 'DELETE', `${OVERRIDES}?id=${encodeURIComponent(id)}`, { token }).catch(() => undefined)
}

test.describe('TC-AGENT-COST-002: model pricing', () => {
  test('pages the catalog on the server and reports counts', async ({ request }) => {
    const token = await getAuthToken(request, 'admin')
    const response = await apiRequest(request, 'GET', `${MODELS}?scope=all&page=1&pageSize=5`, { token })
    expect(response.status(), await response.text()).toBe(200)
    const body = await readJsonSafe<Catalog>(response)
    expect(body!.items.length).toBeLessThanOrEqual(5)
    expect(body!.pageSize).toBe(5)
    expect(body!.total).toBe(body!.counts.all)
    expect(body!.counts.available).toBeLessThanOrEqual(body!.counts.all)
    expect(body!.counts.used).toBeLessThanOrEqual(body!.counts.all)

    const tooLarge = await apiRequest(request, 'GET', `${MODELS}?pageSize=500`, { token })
    expect(tooLarge.status()).toBe(400)
  })

  test('an override becomes the effective price, shows in history and retires', async ({ request }) => {
    const token = await getAuthToken(request, 'admin')
    const provider = 'tc-cost'
    const model = `tc-cost-002-${Date.now()}`
    let overrideId: string | null = null
    try {
      const created = await apiRequest(request, 'POST', OVERRIDES, {
        token,
        data: {
          provider,
          model,
          rules: [
            { meter: 'input', usdPerMillion: '1.25' },
            { meter: 'output', usdPerMillion: '5' },
          ],
          notes: 'TC-AGENT-COST-002',
        },
      })
      expect(created.status(), await created.text()).toBe(201)
      overrideId = (await readJsonSafe<{ id?: string }>(created))?.id ?? null
      expect(overrideId).toBeTruthy()

      const exact = await apiRequest(request, 'GET', `${MODELS}?model=${encodeURIComponent(model)}&provider=${provider}`, { token })
      const catalog = await readJsonSafe<Catalog>(exact)
      expect(catalog!.items).toHaveLength(1)
      expect(catalog!.items[0]).toMatchObject({ provider, model, source: 'override' })
      expect(Number(catalog!.items[0].inputPer1M)).toBe(1.25)
      expect(Number(catalog!.items[0].outputPer1M)).toBe(5)

      const history = await apiRequest(request, 'GET', `${HISTORY}?provider=${provider}&model=${encodeURIComponent(model)}`, { token })
      const versions = (await readJsonSafe<{ items?: Array<{ id: string; source: string }> }>(history))?.items ?? []
      expect(versions.some((version) => version.id === overrideId && version.source === 'override')).toBe(true)

      const retired = await apiRequest(request, 'DELETE', `${OVERRIDES}?id=${encodeURIComponent(overrideId!)}`, { token })
      expect(retired.status()).toBe(200)
      overrideId = null
      const after = await readJsonSafe<Catalog>(await apiRequest(request, 'GET', `${MODELS}?model=${encodeURIComponent(model)}&provider=${provider}`, { token }))
      expect(after!.items, 'a retired override leaves no price for a made-up model').toHaveLength(0)
    } finally {
      await retire(request, token, overrideId)
    }
  })

  test('lists discrepancies and reviews one with optimistic locking', async ({ request }) => {
    const token = await getAuthToken(request, 'admin')
    const listed = await apiRequest(request, 'GET', `${DISCREPANCIES}?status=all&limit=5`, { token })
    expect(listed.status(), await listed.text()).toBe(200)
    const body = await readJsonSafe<{ items: Discrepancy[]; total: number; openCount: number }>(listed)
    expect(body!.openCount).toBeGreaterThanOrEqual(0)
    expect((await apiRequest(request, 'GET', `${DISCREPANCIES}?status=bogus`, { token })).status()).toBe(400)
    expect((await apiRequest(request, 'PATCH', `${DISCREPANCIES}/not-a-uuid`, { token, data: { status: 'accepted' } })).status()).toBe(400)

    const target = body!.items.find((item) => item.status === 'open' || item.status === 'accepted' || item.status === 'dismissed')
    test.skip(!target, 'no discrepancy in this environment — the sync has not run')
    const original = target!.status
    const next = original === 'dismissed' ? 'accepted' : 'dismissed'
    try {
      const stale = await apiRequest(request, 'PATCH', `${DISCREPANCIES}/${target!.id}`, {
        token,
        data: { status: next },
        headers: { [OPTIMISTIC_LOCK_HEADER]: '2020-01-01T00:00:00.000Z' },
      })
      expect(stale.status(), 'a stale version is a conflict').toBe(409)

      const updated = await apiRequest(request, 'PATCH', `${DISCREPANCIES}/${target!.id}`, {
        token,
        data: { status: next },
        headers: { [OPTIMISTIC_LOCK_HEADER]: target!.updatedAt },
      })
      expect(updated.status(), await updated.text()).toBe(200)
      const item = (await readJsonSafe<{ item: Discrepancy & { resolvedAt: string | null } }>(updated))!.item
      expect(item.status).toBe(next)
      expect(item.resolvedAt).toBeTruthy()
    } finally {
      await apiRequest(request, 'PATCH', `${DISCREPANCIES}/${target!.id}`, { token, data: { status: original } }).catch(() => undefined)
    }
  })
})
