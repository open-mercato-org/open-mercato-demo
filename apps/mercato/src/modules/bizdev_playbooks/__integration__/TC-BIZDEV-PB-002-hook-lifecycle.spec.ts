import { expect, test } from '@playwright/test'
import { apiRequest, getAuthToken } from '@open-mercato/core/helpers/integration/api'
import {
  HOOKS_API,
  cleanupFixture,
  createFixture,
  createHook,
  liveReadyHookPayload,
  readHook,
  setHookStatus,
  type PlaybookFixture,
} from './helpers'

/**
 * TC-BIZDEV-PB-002: a hook cannot go Live without a case URL or figures;
 * editing a Live hook's rules sets it back to draft.
 */
test.describe('TC-BIZDEV-PB-002: hook go-live validation and live freeze', () => {
  test('refuses go-live with missing items and reports them', async ({ request }) => {
    const token = await getAuthToken(request, 'admin')
    const fixture: PlaybookFixture = createFixture()
    try {
      const noUrlId = await createHook(request, token, fixture, liveReadyHookPayload(fixture, { publishedCaseUrl: null }))
      const noUrl = await setHookStatus(request, token, noUrlId, 'live')
      expect(noUrl.status()).toBe(422)
      const noUrlBody = (await noUrl.json()) as { code?: string; missing?: string[] }
      expect(noUrlBody.code).toBe('hook_not_publishable')
      expect(noUrlBody.missing).toContain('published_case_url')

      const noFiguresId = await createHook(
        request,
        token,
        fixture,
        liveReadyHookPayload(fixture, { title: `TC no figures ${fixture.suffix}`, publishedFigures: [] }),
      )
      const noFigures = await setHookStatus(request, token, noFiguresId, 'live')
      expect(noFigures.status()).toBe(422)
      const noFiguresBody = (await noFigures.json()) as { missing?: string[] }
      expect(noFiguresBody.missing).toEqual(expect.arrayContaining(['published_figures', 'template_figure:dispatch_time']))
      expect((await readHook(request, token, noFiguresId)).status).toBe('draft')

      const invalidRule = await apiRequest(request, 'POST', HOOKS_API, {
        token,
        data: liveReadyHookPayload(fixture, { useWhen: { field: 'facts.trigger:new_coo', operator: '=', value: 1 } }),
      })
      expect(invalidRule.status()).toBe(422)
    } finally {
      await cleanupFixture(request, token, fixture)
    }
  })

  test('goes live, keeps live on a template-safe edit and drops to draft when rules change', async ({ request }) => {
    const token = await getAuthToken(request, 'admin')
    const fixture: PlaybookFixture = createFixture()
    try {
      const hookId = await createHook(request, token, fixture, liveReadyHookPayload(fixture))
      const goLive = await setHookStatus(request, token, hookId, 'live')
      expect(goLive.status(), await goLive.text()).toBe(200)
      expect((await readHook(request, token, hookId)).status).toBe('live')

      const priorityEdit = await apiRequest(request, 'PUT', HOOKS_API, { token, data: { id: hookId, priority: 20 } })
      expect(priorityEdit.status(), await priorityEdit.text()).toBe(200)
      expect(((await priorityEdit.json()) as { demotedToDraft: boolean }).demotedToDraft).toBe(false)
      expect((await readHook(request, token, hookId)).status).toBe('live')

      const deleteLive = await apiRequest(request, 'DELETE', `${HOOKS_API}?id=${hookId}`, { token })
      expect(deleteLive.status()).toBe(409)

      const ruleEdit = await apiRequest(request, 'PUT', HOOKS_API, {
        token,
        data: { id: hookId, useWhen: { operator: 'AND', rules: [{ field: 'company.headcount', operator: '>=', value: 500 }] } },
      })
      expect(ruleEdit.status(), await ruleEdit.text()).toBe(200)
      expect(((await ruleEdit.json()) as { demotedToDraft: boolean; status: string }).status).toBe('draft')
      expect((await readHook(request, token, hookId)).status).toBe('draft')

      const relive = await setHookStatus(request, token, hookId, 'live')
      expect(relive.status()).toBe(200)
      const retire = await setHookStatus(request, token, hookId, 'retired')
      expect(retire.status()).toBe(200)
      expect((await readHook(request, token, hookId)).status).toBe('retired')
    } finally {
      await cleanupFixture(request, token, fixture)
    }
  })
})
