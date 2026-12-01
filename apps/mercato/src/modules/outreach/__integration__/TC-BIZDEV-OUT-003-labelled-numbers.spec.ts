import { expect, test } from '@playwright/test'
import { getAuthToken } from '@open-mercato/core/helpers/integration/api'
import { cleanupFixture, createDraft, createProspect, createStrategyWithHooks, newFixture } from './helpers'

test.describe('TC-BIZDEV-OUT-003: labelled numbers', () => {
  test('accepts published figures and refuses unlabelled ones; years are ignored', async ({ request }) => {
    test.slow()
    const token = await getAuthToken(request, 'admin')
    const fixture = newFixture()
    const prospectIds: string[] = []
    try {
      const hooks = await createStrategyWithHooks(request, token, fixture)
      const setup = await createProspect(request, token, fixture, hooks)
      prospectIds.push(setup.prospectId)
      const base = { prospectId: setup.prospectId, hookId: setup.hookId, channel: 'linkedin_dm', factsUsed: [setup.confirmedFactId] }

      const published = await createDraft(request, token, {
        ...base,
        body: 'In 2026 a carrier cut planning time by −32%, onboarding took 9 days, and 14,000 documents a month are processed.',
      })
      expect(published.status, JSON.stringify(published.body)).toBe(201)

      const unlabelled = await createDraft(request, token, { ...base, body: 'A carrier cut planning time by 45%.' })
      expect(unlabelled.status).toBe(422)
      expect(unlabelled.body.code).toBe('unlabelled_number')
      expect((unlabelled.body.details as Record<string, unknown>).token).toBe('45%')
      expect(String(unlabelled.body.error)).toContain('45%')

      const wrongDays = await createDraft(request, token, { ...base, body: 'Onboarding took 7 days.' })
      expect(wrongDays.status).toBe(422)
      expect(wrongDays.body.code).toBe('unlabelled_number')

      const wrongCount = await createDraft(request, token, { ...base, body: 'They process 15,000 documents a month.' })
      expect(wrongCount.status).toBe(422)
    } finally {
      await cleanupFixture(request, token, fixture, prospectIds)
    }
  })
})
