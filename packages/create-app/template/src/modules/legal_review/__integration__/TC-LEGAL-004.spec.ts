import { expect, test } from '@playwright/test'
import { getAuthToken } from '@open-mercato/core/helpers/integration/api'
import { login } from '@open-mercato/core/helpers/integration/auth'
import { attachDocument, cleanupRegistered, createCleanupRegistry, createCase, createCompany, createDocument, uniqueStamp } from './legalCaseFixtures'

/**
 * TC-LEGAL-004: the "Legal cases" tab on the CRM company page lists the
 * client's cases, and the case page shows client, documents and the
 * Open review / Run AI review actions. Run AI review is not clicked: it would
 * start a real agent run.
 */

export const integrationMeta = {
  dependsOnModules: ['legal_review', 'customers', 'documents'],
}

const COMPANY_TAB_ID = 'legal_review.injection.company-cases-tab'

test.describe('TC-LEGAL-004: company tab and case page', () => {
  const registry = createCleanupRegistry()
  test.afterAll(async () => {
    await cleanupRegistered(registry)
  })

  test('lists the client cases on the company page and opens the case with its documents', async ({ page, request }) => {
    test.slow()
    const stamp = uniqueStamp()
    const clientName = `TC-LEGAL-004 Client ${stamp}`
    const caseTitle = `TC-LEGAL-004 NDA case ${stamp}`
    const documentTitle = `TC-LEGAL-004 NDA ${stamp}`
    let token: string | null = null
    let companyId: string | null = null
    let caseId: string | null = null
    let documentId: string | null = null
    let matterId: string | null = null
    try {
      token = await getAuthToken(request, 'admin')
      companyId = await createCompany(request, token, clientName, registry)
      caseId = (await createCase(request, token, {
        reference: `LC-${stamp}`.slice(0, 40),
        title: caseTitle,
        description: 'Prepare the NDA before any data is shared.',
        clientCompanyId: companyId,
      }, registry)).id
      documentId = await createDocument(request, token, documentTitle, registry)
      matterId = await attachDocument(request, token, caseId, documentId, registry)

      await login(page, 'admin')
      await page.goto(`/backend/customers/companies-v2/${companyId}?tab=${COMPANY_TAB_ID}`, { waitUntil: 'domcontentloaded' })
      const tab = page.getByTestId('legal-review-company-cases')
      await expect(tab).toBeVisible({ timeout: 30_000 })
      const caseLink = tab.getByRole('link', { name: caseTitle })
      await expect(caseLink).toBeVisible()

      await caseLink.click()
      await expect(page).toHaveURL(new RegExp(`/backend/legal_review/cases/${caseId}$`))
      const detail = page.getByTestId('legal-case-detail')
      await expect(detail.getByRole('heading', { name: caseTitle })).toBeVisible({ timeout: 30_000 })
      await expect(detail.getByTestId('legal-case-client-link')).toHaveAttribute('href', `/backend/customers/companies-v2/${companyId}`)
      await expect(detail.getByText('Prepare the NDA before any data is shared.')).toBeVisible()

      const row = detail.getByTestId('legal-case-document-row')
      await expect(row).toHaveCount(1)
      await expect(row.getByText(documentTitle)).toBeVisible()
      await expect(row.getByText('Not reviewed yet')).toBeVisible()
      await expect(row.getByTestId('legal-case-open-review')).toHaveAttribute('href', `/backend/documents/${documentId}`)
      await expect(row.getByTestId('legal-case-run-review')).toHaveText(/Run AI review/)
      await expect(row.getByTestId('legal-case-run-review')).toBeEnabled()
    } finally {
      await cleanupRegistered(registry)
    }
  })
})
