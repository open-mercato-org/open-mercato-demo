import { expect, test } from '@playwright/test'
import { apiRequest, getAuthToken } from '@open-mercato/core/helpers/integration/api'
import { readJsonSafe } from '@open-mercato/core/helpers/integration/generalFixtures'
import { COMPANIES_API, addCompany, cleanupFixture, createFixture, createPublishedStrategy } from './helpers'

test.describe('TC-BIZDEV-PR-001: add a company by hand', () => {
  test('dedupes the CRM company by domain and creates one prospect profile', async ({ request }) => {
    const token = await getAuthToken(request, 'admin')
    const fixture = createFixture()
    try {
      const { strategyId } = await createPublishedStrategy(request, token, fixture)
      const domain = `tc-${fixture.stamp}.example`
      const first = await addCompany(request, token, fixture, {
        strategyId,
        name: `TC Freight ${fixture.stamp}`,
        domain,
        industry: 'logistics',
        country: 'DE',
        headcount: 640,
      })
      expect(first.created).toBe(true)
      expect(first.companyCreated).toBe(true)

      const second = await addCompany(request, token, fixture, {
        strategyId,
        name: `TC Freight renamed ${fixture.stamp}`,
        domain: `https://www.${domain}/about`,
      })
      expect(second.customerCompanyId).toBe(first.customerCompanyId)
      expect(second.matchedBy).toBe('domain')
      expect(second.companyCreated).toBe(false)
      expect(second.created).toBe(false)
      expect(second.profileId).toBe(first.profileId)

      const list = await apiRequest(request, 'GET', `${COMPANIES_API}?strategyId=${strategyId}&pageSize=10`, { token })
      const body = await readJsonSafe<{ items?: Array<{ id: string; customerCompanyId: string; source: string; companyName: string | null }> }>(list)
      expect(list.status()).toBe(200)
      expect(body?.items?.length).toBe(1)
      expect(body?.items?.[0]).toMatchObject({ id: first.profileId, source: 'manual', companyName: `TC Freight ${fixture.stamp}` })

      const facts = await apiRequest(request, 'GET', `/api/prospects/facts?customerCompanyId=${first.customerCompanyId}&pageSize=10`, { token })
      const factsBody = await readJsonSafe<{ items?: Array<{ key: string; status: string; origin: string }> }>(facts)
      expect(factsBody?.items?.map((fact) => fact.key).sort()).toEqual(['headcount', 'hq_country', 'industry'])
      expect(factsBody?.items?.every((fact) => fact.status === 'confirmed' && fact.origin === 'human')).toBe(true)

      const invalid = await apiRequest(request, 'POST', COMPANIES_API, {
        token,
        data: { strategyId, company: { name: 'x'.repeat(201) } },
      })
      expect(invalid.status()).toBe(400)
    } finally {
      await cleanupFixture(request, token, fixture)
    }
  })
})
