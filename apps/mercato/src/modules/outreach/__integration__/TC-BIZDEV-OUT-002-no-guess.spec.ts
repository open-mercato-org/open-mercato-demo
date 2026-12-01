import { expect, test } from '@playwright/test'
import { getAuthToken } from '@open-mercato/core/helpers/integration/api'
import { cleanupFixture, createDraft, createProspect, createStrategyWithHooks, newFixture } from './helpers'

test.describe('TC-BIZDEV-OUT-002: no message on a guess', () => {
  test('refuses a draft with a Likely fact and a draft on a Draft hook', async ({ request }) => {
    test.slow()
    const token = await getAuthToken(request, 'admin')
    const fixture = newFixture()
    const prospectIds: string[] = []
    try {
      const hooks = await createStrategyWithHooks(request, token, fixture)
      const setup = await createProspect(request, token, fixture, hooks)
      prospectIds.push(setup.prospectId)
      const body = 'Hi Anna, a carrier cut dispatch planning time by −32%.'

      const likely = await createDraft(request, token, {
        prospectId: setup.prospectId,
        hookId: setup.hookId,
        channel: 'linkedin_dm',
        body,
        factsUsed: [setup.likelyFactId],
      })
      expect(likely.status).toBe(422)
      expect(likely.body.code).toBe('draft_requires_confirmed_facts')

      const draftHook = await createDraft(request, token, {
        prospectId: setup.prospectId,
        hookId: setup.draftHookId,
        channel: 'linkedin_dm',
        body,
        factsUsed: [setup.confirmedFactId],
      })
      expect(draftHook.status).toBe(422)
      expect(draftHook.body.code).toBe('hook_not_live')

      const grounded = await createDraft(request, token, {
        prospectId: setup.prospectId,
        hookId: setup.hookId,
        channel: 'linkedin_dm',
        body,
        factsUsed: [setup.confirmedFactId],
      })
      expect(grounded.status, JSON.stringify(grounded.body)).toBe(201)
    } finally {
      await cleanupFixture(request, token, fixture, prospectIds)
    }
  })
})
