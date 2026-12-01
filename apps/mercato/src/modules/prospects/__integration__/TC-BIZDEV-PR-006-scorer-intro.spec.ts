import { expect, test } from '@playwright/test'
import { apiRequest, getAuthToken } from '@open-mercato/core/helpers/integration/api'
import {
  FACTS_API,
  PROSPECTS_API,
  addCompany,
  cleanupFixture,
  connectionsCsv,
  createFixture,
  createPublishedStrategy,
  createScopedUser,
  daysAgo,
  importConnections,
  readProspect,
  setSeatOk,
  type ProspectRecord,
} from './helpers'

function expectedBand(prospect: ProspectRecord): string {
  const score = prospect.weightedScore ?? 0
  if (score >= 70) return 'hot'
  if (score >= 45) return 'warm'
  return 'nurture'
}

test.describe('TC-BIZDEV-PR-006: deterministic score, band and next action', () => {
  test('asks for an intro via a colleague when the owner is cold and follows the ladder', async ({ request }) => {
    test.slow()
    const token = await getAuthToken(request, 'admin')
    const fixture = createFixture()
    try {
      const { strategyId } = await createPublishedStrategy(request, token, fixture)
      const company = await addCompany(request, token, fixture, {
        strategyId,
        name: `TC Score ${fixture.stamp}`,
        domain: `tc-score-${fixture.stamp}.example`,
        industry: 'logistics',
        country: 'DE',
        headcount: 800,
      })
      const seat = await setSeatOk(request, token, fixture, {
        customerCompanyId: company.customerCompanyId,
        strategyId,
        rank: 1,
        seatTitle: 'COO',
        firstName: 'Iris',
        lastName: `Intro${fixture.stamp}`,
        profileUrl: `https://www.linkedin.com/in/iris-intro-${fixture.stamp}`,
      })
      const fitOnly = await readProspect(request, token, seat.prospectId)
      expect(fitOnly.fitScore).toBe(100)
      expect(fitOnly.timingScore).toBe(0)
      expect(fitOnly.nextAction).toBe('connect')
      expect(fitOnly.band).toBe(expectedBand(fitOnly))

      const trigger = await apiRequest(request, 'POST', FACTS_API, {
        token,
        data: {
          customerCompanyId: company.customerCompanyId,
          strategyId,
          key: 'trigger:new_coo',
          value: 'New COO appointed',
          sourceUrl: `https://tc-score-${fixture.stamp}.example/news`,
          observedAt: daysAgo(0),
        },
      })
      expect(trigger.status()).toBe(201)
      const timed = await readProspect(request, token, seat.prospectId)
      expect(timed.timingScore).toBe(100)
      expect(timed.weightedScore).toBe(Math.round((100 * 40 + 10 * 30 + 100 * 30) / 100))
      expect(timed.band).toBe('hot')

      const colleague = await createScopedUser(request, token, fixture, 'colleague', ['prospects.view', 'prospects.connections.import'])
      await importConnections(
        request,
        colleague.token,
        fixture,
        connectionsCsv([{ firstName: 'Iris', lastName: `Intro${fixture.stamp}`, url: `https://www.linkedin.com/in/iris-intro-${fixture.stamp}`, company: 'Elsewhere', position: 'COO' }]),
      )
      const intro = await readProspect(request, token, seat.prospectId)
      expect(intro.nextAction).toBe('ask_for_intro')
      expect(intro.introUserId).toBe(colleague.userId)
      expect(intro.warmthScore).toBe(20)

      const ladder: Array<[string, string]> = [
        ['acquaintance', 'dm'],
        ['connected', 'dm'],
        ['ally', 'ask_for_call'],
        ['advocate', 'ask_for_call'],
        ['cold', 'ask_for_intro'],
      ]
      for (const [level, action] of ladder) {
        const response = await apiRequest(request, 'POST', `${PROSPECTS_API}/${seat.prospectId}/warmth`, { token, data: { warmthLevel: level } })
        expect(response.status(), await response.text()).toBe(200)
        const prospect = await readProspect(request, token, seat.prospectId)
        expect(prospect.nextAction, `ladder ${level}`).toBe(action)
        expect(prospect.band, `band for ${level}`).toBe(expectedBand(prospect))
      }
    } finally {
      await cleanupFixture(request, token, fixture)
    }
  })
})
