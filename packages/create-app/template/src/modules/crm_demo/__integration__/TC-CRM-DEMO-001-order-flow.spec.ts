import { expect, test } from '@playwright/test'
import { apiRequest, getAuthToken } from '@open-mercato/core/helpers/integration/api'

type OrderSummary = { id: string; step: string; stage: string; quoteNumber: string | null; quoteTotal: number | null; dealId: string | null; hasUnreadReply: boolean }
type DemoState = { orders: OrderSummary[]; paused: boolean }

async function readJson<T>(response: { json: () => Promise<unknown> }): Promise<T> {
  return (await response.json()) as T
}

test.describe('TC-CRM-DEMO-001: New order to sent quote', () => {
  test('an e-mail request becomes a priced quote, an approved reply and a flagged customer reply', async ({ request }) => {
    const token = await getAuthToken(request, 'admin')
    try {
      const seeded = await apiRequest(request, 'POST', '/api/crm_demo/runner/seed', { token })
      expect(seeded.ok()).toBeTruthy()
      await apiRequest(request, 'PUT', '/api/crm_demo/settings/agent-mode', { token, data: { mode: 'scripted' } })

      const created = await apiRequest(request, 'POST', '/api/crm_demo/orders', { token })
      expect(created.status()).toBe(201)
      const { order } = await readJson<{ order: OrderSummary }>(created)
      expect(order.step).toBe('read')
      expect(order.dealId).toBeTruthy()

      let current: OrderSummary | undefined
      for (let attempt = 0; attempt < 12; attempt += 1) {
        const stepped = await apiRequest(request, 'POST', '/api/crm_demo/runner/step', { token })
        const state = await readJson<DemoState>(stepped)
        current = state.orders.find((entry) => entry.id === order.id)
        if (current?.step === 'draft') break
      }
      expect(current?.step).toBe('draft')
      expect(current?.stage).toBe('drafts')
      expect(current?.quoteTotal).toBe(8316)

      const detailResponse = await apiRequest(request, 'GET', `/api/crm_demo/orders/${order.id}`, { token })
      const detail = (await readJson<{ order: { draftSubject: string; draftBody: string } }>(detailResponse)).order
      expect(detail.draftBody).toContain('8,316.00')

      const pdf = await apiRequest(request, 'GET', `/api/crm_demo/orders/${order.id}/pdf`, { token })
      expect(pdf.status()).toBe(200)

      const sent = await apiRequest(request, 'POST', `/api/crm_demo/orders/${order.id}/send`, {
        token,
        data: { subject: detail.draftSubject, body: `${detail.draftBody}\n\nEdited before sending.` },
      })
      expect(sent.ok()).toBeTruthy()
      const sentOrder = (await readJson<{ order: OrderSummary & { sentBody: string } }>(sent)).order
      expect(sentOrder.step).toBe('sent')
      expect(sentOrder.sentBody).toContain('Edited before sending.')

      const replied = await apiRequest(request, 'POST', `/api/crm_demo/orders/${order.id}/simulate-reply`, { token })
      expect((await readJson<{ order: OrderSummary }>(replied)).order.hasUnreadReply).toBe(true)

      const priority = await readJson<{ items: Array<{ reason: string; order: OrderSummary }> }>(
        await apiRequest(request, 'GET', '/api/crm_demo/priority', { token }),
      )
      expect(priority.items[0]?.reason).toBe('reply')
      expect(priority.items[0]?.order.id).toBe(order.id)

      const reviewed = await apiRequest(request, 'POST', `/api/crm_demo/orders/${order.id}/mark-reviewed`, { token })
      expect((await readJson<{ order: OrderSummary }>(reviewed)).order.hasUnreadReply).toBe(false)
    } finally {
      await apiRequest(request, 'POST', '/api/crm_demo/runner/reset', { token })
    }
  })
})
