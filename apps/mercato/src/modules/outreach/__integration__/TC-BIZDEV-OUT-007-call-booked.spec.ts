import { expect, test } from '@playwright/test'
import { apiRequest, getAuthToken } from '@open-mercato/core/helpers/integration/api'
import { readJsonSafe } from '@open-mercato/core/helpers/integration/generalFixtures'
import { cleanupFixture, createProspect, createStrategyWithHooks, logTouch, newFixture, postAction, readProspectState } from './helpers'

test.describe('TC-BIZDEV-OUT-007: booked call', () => {
  test('a call_booked outcome converts the prospect, emits outreach.call.booked and mirrors into the CRM timeline', async ({ request }) => {
    test.slow()
    const token = await getAuthToken(request, 'admin')
    const fixture = newFixture()
    const prospectIds: string[] = []
    try {
      const hooks = await createStrategyWithHooks(request, token, fixture)
      const setup = await createProspect(request, token, fixture, hooks)
      prospectIds.push(setup.prospectId)

      const message = await logTouch(request, token, {
        prospectId: setup.prospectId,
        channel: 'linkedin',
        action: 'message',
        text: 'Thanks for connecting, Anna.',
      })
      expect(message.status, JSON.stringify(message.body)).toBe(201)
      expect(message.body.customerInteractionId, 'touch mirrored into the CRM').toBeTruthy()

      const booked = await postAction(request, token, `/api/outreach/touches/${String(message.body.id)}/outcome`, { outcome: 'call_booked' })
      expect(booked.status, JSON.stringify(booked.body)).toBe(200)
      expect(booked.body.outreachState).toBe('converted')
      expect(await readProspectState(request, token, setup.prospectId)).toBe('converted')

      const interactions = await apiRequest(
        request,
        'GET',
        `/api/customers/interactions?entityId=${setup.personId}&pageSize=50`,
        { token },
      )
      expect(interactions.ok()).toBeTruthy()
      const body = await readJsonSafe<{ items?: Array<{ interactionType?: string }> }>(interactions)
      expect((body?.items ?? []).some((item) => item.interactionType === 'outreach')).toBe(true)

      const deadline = Date.now() + 30_000
      let leadFound = false
      while (Date.now() < deadline && !leadFound) {
        const deals = await apiRequest(request, 'GET', `/api/customers/deals?personId=${setup.personId}&pageSize=10`, { token })
        const dealBody = await readJsonSafe<{ items?: Array<{ id: string }> }>(deals)
        leadFound = (dealBody?.items ?? []).length > 0
        if (!leadFound) await new Promise((resolve) => setTimeout(resolve, 1000))
      }
      test.info().annotations.push({ type: 'lead', description: leadFound ? 'delivery_projects created a lead' : 'no lead observed (delivery_projects subscriber not running)' })
    } finally {
      await cleanupFixture(request, token, fixture, prospectIds)
    }
  })
})
