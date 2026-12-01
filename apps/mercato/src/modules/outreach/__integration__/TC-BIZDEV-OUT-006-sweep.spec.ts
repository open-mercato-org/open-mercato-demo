import { expect, test } from '@playwright/test'
import { getAuthToken } from '@open-mercato/core/helpers/integration/api'
import { cleanupFixture, createProspect, createStrategyWithHooks, logTouch, newFixture, postAction, readProspectState, runOutreachSweep, scopeOf } from './helpers'

const DAY = 86_400_000

test.describe('TC-BIZDEV-OUT-006: follow-up sweep', () => {
  test('marks follow-up due after 10 days, puts the prospect on hold after 3 unanswered messages, and resumes', async ({ request }) => {
    test.slow()
    const token = await getAuthToken(request, 'admin')
    const { tenantId, organizationId } = scopeOf(token)
    const fixture = newFixture()
    const prospectIds: string[] = []
    try {
      const hooks = await createStrategyWithHooks(request, token, fixture)
      const setup = await createProspect(request, token, fixture, hooks)
      prospectIds.push(setup.prospectId)
      const start = new Date(Date.now() - 40 * DAY)

      const first = await logTouch(request, token, {
        prospectId: setup.prospectId,
        channel: 'linkedin',
        action: 'message',
        occurredAt: start.toISOString(),
      })
      expect(first.status, JSON.stringify(first.body)).toBe(201)

      runOutreachSweep(tenantId, organizationId, setup.prospectId, new Date(start.getTime() + 9 * DAY))
      expect(await readProspectState(request, token, setup.prospectId)).toBe('active')

      runOutreachSweep(tenantId, organizationId, setup.prospectId, new Date(start.getTime() + 10 * DAY + 60_000))
      expect(await readProspectState(request, token, setup.prospectId)).toBe('follow_up_due')

      for (const offset of [11, 22]) {
        const followUp = await logTouch(request, token, {
          prospectId: setup.prospectId,
          channel: 'linkedin',
          action: 'follow_up',
          occurredAt: new Date(start.getTime() + offset * DAY).toISOString(),
        })
        expect(followUp.status, JSON.stringify(followUp.body)).toBe(201)
        runOutreachSweep(tenantId, organizationId, setup.prospectId, new Date(start.getTime() + (offset + 10) * DAY + 60_000))
      }
      expect(await readProspectState(request, token, setup.prospectId)).toBe('on_hold')

      const resumed = await postAction(request, token, `/api/outreach/prospects/${setup.prospectId}/resume`, { reason: 'New trigger' })
      expect(resumed.status, JSON.stringify(resumed.body)).toBe(200)
      expect(await readProspectState(request, token, setup.prospectId)).toBe('active')

      runOutreachSweep(tenantId, organizationId, setup.prospectId, new Date(Date.now() + DAY))
      expect(await readProspectState(request, token, setup.prospectId)).toBe('active')
    } finally {
      await cleanupFixture(request, token, fixture, prospectIds)
    }
  })
})
