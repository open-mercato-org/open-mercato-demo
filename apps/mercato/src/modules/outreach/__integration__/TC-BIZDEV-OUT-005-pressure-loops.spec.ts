import { expect, test } from '@playwright/test'
import { getAuthToken } from '@open-mercato/core/helpers/integration/api'
import { cleanupFixture, createDraft, createProspect, createStrategyWithHooks, logTouch, newFixture, postAction, readProspectState } from './helpers'

test.describe('TC-BIZDEV-OUT-005: no pressure loops', () => {
  test('a pending connection request blocks drafts and touches until its outcome is logged', async ({ request }) => {
    test.slow()
    const token = await getAuthToken(request, 'admin')
    const fixture = newFixture()
    const prospectIds: string[] = []
    try {
      const hooks = await createStrategyWithHooks(request, token, fixture)
      const setup = await createProspect(request, token, fixture, hooks)
      prospectIds.push(setup.prospectId)
      const note = await createDraft(request, token, {
        prospectId: setup.prospectId,
        hookId: setup.hookId,
        channel: 'linkedin_connection_note',
        body: 'Hi Anna, we helped a carrier cut planning time by −32%. Happy to connect.',
        factsUsed: [setup.confirmedFactId],
      })
      expect(note.status, JSON.stringify(note.body)).toBe(201)
      const noteId = String(note.body.id)
      expect((await postAction(request, token, `/api/outreach/drafts/${noteId}/approve`)).status).toBe(200)

      const sent = await logTouch(request, token, {
        prospectId: setup.prospectId,
        draftId: noteId,
        channel: 'linkedin',
        action: 'connection_request',
      })
      expect(sent.status, JSON.stringify(sent.body)).toBe(201)
      const connectionTouchId = String(sent.body.id)
      expect(await readProspectState(request, token, setup.prospectId)).toBe('awaiting_connection')

      const blockedDraft = await createDraft(request, token, {
        prospectId: setup.prospectId,
        hookId: setup.hookId,
        channel: 'linkedin_dm',
        body: 'Following up on my note.',
        factsUsed: [setup.confirmedFactId],
      })
      expect(blockedDraft.status).toBe(409)
      expect(blockedDraft.body.code).toBe('connection_pending')

      const blockedTouch = await logTouch(request, token, { prospectId: setup.prospectId, channel: 'linkedin', action: 'message' })
      expect(blockedTouch.status).toBe(409)
      expect(blockedTouch.body.code).toBe('connection_pending')

      const accepted = await postAction(request, token, `/api/outreach/touches/${connectionTouchId}/outcome`, { outcome: 'accepted' })
      expect(accepted.status, JSON.stringify(accepted.body)).toBe(200)
      expect(await readProspectState(request, token, setup.prospectId)).toBe('active')

      const unblocked = await createDraft(request, token, {
        prospectId: setup.prospectId,
        hookId: setup.hookId,
        channel: 'linkedin_dm',
        body: 'Thanks for connecting, Anna. A carrier cut dispatch planning time by −32%.',
        factsUsed: [setup.confirmedFactId],
      })
      expect(unblocked.status, JSON.stringify(unblocked.body)).toBe(201)
    } finally {
      await cleanupFixture(request, token, fixture, prospectIds)
    }
  })
})
