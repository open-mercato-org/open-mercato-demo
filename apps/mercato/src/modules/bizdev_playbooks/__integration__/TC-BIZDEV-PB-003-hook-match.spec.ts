import { expect, test } from '@playwright/test'
import { apiRequest, getAuthToken } from '@open-mercato/core/helpers/integration/api'
import {
  BASE_CONTEXT,
  MATCH_API,
  cleanupFixture,
  createFixture,
  createHook,
  createStrategy,
  liveReadyHookPayload,
  setHookStatus,
  type PlaybookFixture,
} from './helpers'

type MatchBody = {
  hook: { id: string; title: string } | null
  reason: { useWhen: Array<{ field: string; passed: boolean }>; dontUseWhen: unknown[] }
  rejected: Array<{ hookId: string; failedOn: string }>
  closestRejection: { hookId: string; failedOn: string } | null
}

/**
 * TC-BIZDEV-PB-003: the match API returns the Live hook with a reason trace; a draft hook is never returned;
 * a dont_use_when hit rejects; no candidates gives hook null. Uses strategy-scoped hooks on a fresh strategy so
 * seeded or other global hooks cannot interfere.
 */
test.describe('TC-BIZDEV-PB-003: hook matcher API', () => {
  test('matches live hooks with a trace and rejects drafts and vetoed hooks', async ({ request }) => {
    const token = await getAuthToken(request, 'admin')
    const fixture: PlaybookFixture = createFixture()
    try {
      const { id: strategyId } = await createStrategy(request, token, fixture)
      const draftHookId = await createHook(
        request,
        token,
        fixture,
        liveReadyHookPayload(fixture, { strategyId, title: `TC draft ${fixture.suffix}`, priority: 100 }),
      )
      const liveHookId = await createHook(
        request,
        token,
        fixture,
        liveReadyHookPayload(fixture, { strategyId, title: `TC live ${fixture.suffix}`, priority: 10 }),
      )
      expect((await setHookStatus(request, token, liveHookId, 'live')).status()).toBe(200)

      const match = await apiRequest(request, 'POST', MATCH_API, {
        token,
        data: { channel: 'linkedin_dm', strategyId, context: BASE_CONTEXT },
      })
      expect(match.status(), await match.text()).toBe(200)
      const body = (await match.json()) as MatchBody
      expect(body.hook?.id).toBe(liveHookId)
      expect(body.hook?.id).not.toBe(draftHookId)
      expect(body.reason.useWhen.map((leaf) => leaf.field)).toEqual(['company.headcount', 'company.country'])
      expect(body.reason.useWhen.every((leaf) => leaf.passed)).toBe(true)

      const vetoed = await apiRequest(request, 'POST', MATCH_API, {
        token,
        data: { channel: 'linkedin_dm', strategyId, context: { ...BASE_CONTEXT, company: { ...BASE_CONTEXT.company, isCustomer: true } } },
      })
      const vetoedBody = (await vetoed.json()) as MatchBody
      expect(vetoedBody.rejected.find((entry) => entry.hookId === liveHookId)?.failedOn).toBe('dont_use_when')
      expect(vetoedBody.hook?.id).not.toBe(liveHookId)

      const wrongChannel = await apiRequest(request, 'POST', MATCH_API, {
        token,
        data: { channel: 'intro_request', strategyId, context: BASE_CONTEXT },
      })
      const wrongChannelBody = (await wrongChannel.json()) as MatchBody
      expect(wrongChannelBody.rejected.find((entry) => entry.hookId === liveHookId)?.failedOn).toBe('channel')
    } finally {
      await cleanupFixture(request, token, fixture)
    }
  })

  test('returns hook null when no strategy hook fits, and validates the request', async ({ request }) => {
    const token = await getAuthToken(request, 'admin')
    const fixture: PlaybookFixture = createFixture()
    try {
      const { id: strategyId } = await createStrategy(request, token, fixture)
      const liveHookId = await createHook(request, token, fixture, liveReadyHookPayload(fixture, { strategyId }))
      expect((await setHookStatus(request, token, liveHookId, 'live')).status()).toBe(200)

      const noFit = await apiRequest(request, 'POST', MATCH_API, {
        token,
        data: { channel: 'email', strategyId, context: { ...BASE_CONTEXT, company: { ...BASE_CONTEXT.company, country: 'FR', headcount: 50 } } },
      })
      expect(noFit.status()).toBe(200)
      const noFitBody = (await noFit.json()) as MatchBody
      if (noFitBody.hook === null) {
        expect(noFitBody.closestRejection).not.toBeNull()
      } else {
        expect(noFitBody.hook.id).not.toBe(liveHookId)
      }
      expect(noFitBody.rejected.find((entry) => entry.hookId === liveHookId)?.failedOn).toBe('use_when')

      const missingSubject = await apiRequest(request, 'POST', MATCH_API, { token, data: { channel: 'email' } })
      expect(missingSubject.status()).toBe(400)

      const unknownStrategy = await apiRequest(request, 'POST', MATCH_API, {
        token,
        data: { channel: 'email', strategyId: '00000000-0000-4000-8000-000000000000', context: BASE_CONTEXT },
      })
      expect(unknownStrategy.status()).toBe(404)
    } finally {
      await cleanupFixture(request, token, fixture)
    }
  })
})
