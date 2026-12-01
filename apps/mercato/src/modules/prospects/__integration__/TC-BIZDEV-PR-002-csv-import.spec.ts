import { expect, test } from '@playwright/test'
import { apiRequest, getAuthToken } from '@open-mercato/core/helpers/integration/api'
import { readJsonSafe } from '@open-mercato/core/helpers/integration/generalFixtures'
import { drainIntegrationQueue } from '@open-mercato/core/helpers/integration/queue'
import { COMPANIES_API, cleanupFixture, createFixture, createPublishedStrategy } from './helpers'

type PreviewBody = {
  previewId: string
  rows: Array<{ line: number; status: string; errors?: Record<string, string> }>
  counts: { new: number; existing: number; invalid: number }
}

test.describe('TC-BIZDEV-PR-002: company CSV import', () => {
  test('previews per-row status, refuses over-long values and imports the valid rows', async ({ request }) => {
    test.slow()
    const token = await getAuthToken(request, 'admin')
    const fixture = createFixture()
    try {
      const { strategyId } = await createPublishedStrategy(request, token, fixture)
      const csv = [
        'name,domain,website,industry,country,headcount,notes',
        `TC Import A ${fixture.stamp},tc-a-${fixture.stamp}.example,,logistics,DE,450,first`,
        `,tc-missing-${fixture.stamp}.example,,,,,`,
        `TC Import Long ${fixture.stamp},tc-long-${fixture.stamp}.example,,,,,${'n'.repeat(2001)}`,
        `TC Import B ${fixture.stamp},tc-b-${fixture.stamp}.example,https://tc-b-${fixture.stamp}.example,3PL,PL,900,second`,
      ].join('\n')

      const preview = await apiRequest(request, 'POST', '/api/prospects/import/preview', { token, data: { strategyId, content: csv } })
      const previewBody = await readJsonSafe<PreviewBody>(preview)
      expect(preview.status(), JSON.stringify(previewBody)).toBe(200)
      expect(previewBody?.rows.map((row) => row.status)).toEqual(['new', 'invalid', 'invalid', 'new'])
      expect(previewBody?.rows[1].errors).toEqual({ name: 'prospects.import.errors.nameRequired' })
      expect(previewBody?.rows[2].errors).toEqual({ notes: 'prospects.import.errors.tooLong' })
      expect(previewBody?.counts).toEqual({ new: 2, existing: 0, invalid: 2 })

      const commit = await apiRequest(request, 'POST', '/api/prospects/import/commit', { token, data: { previewId: previewBody!.previewId } })
      const commitBody = await readJsonSafe<{ progressJobId: string | null; queued: number }>(commit)
      expect(commit.status(), JSON.stringify(commitBody)).toBe(202)
      expect(commitBody?.queued).toBe(2)
      expect(typeof commitBody?.progressJobId).toBe('string')

      await drainIntegrationQueue('prospects-company-import')
      await expect
        .poll(async () => {
          const list = await apiRequest(request, 'GET', `${COMPANIES_API}?strategyId=${strategyId}&pageSize=10`, { token })
          const body = await readJsonSafe<{ items?: Array<{ id: string; customerCompanyId: string; source: string }> }>(list)
          for (const item of body?.items ?? []) {
            if (!fixture.profileIds.includes(item.id)) fixture.profileIds.push(item.id)
            if (!fixture.companyIds.includes(item.customerCompanyId)) fixture.companyIds.push(item.customerCompanyId)
          }
          return (body?.items ?? []).filter((item) => item.source === 'import').length
        }, { timeout: 30_000 })
        .toBe(2)

      const reused = await apiRequest(request, 'POST', '/api/prospects/import/commit', { token, data: { previewId: previewBody!.previewId } })
      expect(reused.status()).toBe(404)

      const tooMany = ['name', ...Array.from({ length: 501 }, (_, index) => `Row ${index}`)].join('\n')
      const refused = await apiRequest(request, 'POST', '/api/prospects/import/preview', { token, data: { strategyId, content: tooMany } })
      const refusedBody = await readJsonSafe<{ code?: string }>(refused)
      expect(refused.status()).toBe(422)
      expect(refusedBody?.code).toBe('too_many_rows')
    } finally {
      await cleanupFixture(request, token, fixture)
    }
  })
})
