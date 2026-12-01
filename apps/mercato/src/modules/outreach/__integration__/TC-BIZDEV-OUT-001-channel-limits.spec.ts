import { expect, test } from '@playwright/test'
import { getAuthToken } from '@open-mercato/core/helpers/integration/api'
import { cleanupFixture, createDraft, createProspect, createStrategyWithHooks, newFixture, type OutreachFixture } from './helpers'

test.describe('TC-BIZDEV-OUT-001: channel text limits', () => {
  test('refuses a 300-character connection note, accepts 299, refuses a 121-character email subject', async ({ request }) => {
    test.slow()
    const token = await getAuthToken(request, 'admin')
    const fixture: OutreachFixture = newFixture()
    const prospectIds: string[] = []
    try {
      const hooks = await createStrategyWithHooks(request, token, fixture)
      const setup = await createProspect(request, token, fixture, hooks)
      prospectIds.push(setup.prospectId)
      const base = { prospectId: setup.prospectId, hookId: setup.hookId, factsUsed: [setup.confirmedFactId] }

      const tooLong = await createDraft(request, token, { ...base, channel: 'linkedin_connection_note', body: 'a'.repeat(300) })
      expect(tooLong.status).toBe(422)
      expect(tooLong.body.code).toBe('text_limit')
      expect(String((tooLong.body.fieldErrors as Record<string, string>).body)).toContain('300 / 299')

      const fits = await createDraft(request, token, { ...base, channel: 'linkedin_connection_note', body: 'a'.repeat(299) })
      expect(fits.status, JSON.stringify(fits.body)).toBe(201)

      const subject = await createDraft(request, token, { ...base, channel: 'email', subject: 's'.repeat(121), body: 'Hello' })
      expect(subject.status).toBe(400)
      expect(Object.keys((subject.body.fieldErrors as Record<string, string>) ?? {})).toContain('subject')
    } finally {
      await cleanupFixture(request, token, fixture, prospectIds)
    }
  })
})
