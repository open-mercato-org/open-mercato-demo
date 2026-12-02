import { expect, test } from '@playwright/test'
import { getAuthToken } from '@open-mercato/core/helpers/integration/api'
import { login } from '@open-mercato/core/helpers/integration/auth'
import { getTokenScope } from '@open-mercato/core/helpers/integration/generalFixtures'
import { attachDocument, cleanupRegistered, createCleanupRegistry, createCase, createCompany, createDocument, createMeeting, uniqueStamp } from './legalCaseFixtures'

/**
 * TC-LEGAL-005: the "Legal meeting" calendar event type. Opening a legal
 * meeting in the calendar editor shows the legal case linked to it (through
 * `sourceInteractionId`) with Open case and Open review.
 */

export const integrationMeta = {
  dependsOnModules: ['legal_review', 'customers', 'documents'],
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function mondayOf(date: Date): Date {
  const offset = (date.getDay() + 6) % 7
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - offset)
}

test.describe('TC-LEGAL-005: legal meeting panel in the calendar editor', () => {
  const registry = createCleanupRegistry()
  test.afterAll(async () => {
    await cleanupRegistered(registry)
  })

  test('shows the linked case with Open case and Open review', async ({ page, request }) => {
    test.slow()
    const stamp = uniqueStamp()
    const meetingTitle = `TC-LEGAL-005 Legal meeting ${stamp}`
    const caseTitle = `TC-LEGAL-005 case ${stamp}`
    const reference = `LC-${stamp}`.slice(0, 40)
    let token: string | null = null
    let companyId: string | null = null
    let meetingId: string | null = null
    let caseId: string | null = null
    let documentId: string | null = null
    let matterId: string | null = null
    const now = new Date()
    const scheduledAt = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 11 + test.info().retry, 0, 0, 0)
    if (scheduledAt.getDay() === 0 || scheduledAt.getDay() === 6) {
      scheduledAt.setDate(scheduledAt.getDate() + (scheduledAt.getDay() === 6 ? 2 : 1))
    }
    try {
      token = await getAuthToken(request, 'admin')
      const scope = getTokenScope(token)
      companyId = await createCompany(request, token, `TC-LEGAL-005 Client ${stamp}`, registry)
      meetingId = await createMeeting(request, token, { companyId, title: meetingTitle, scheduledAt, ownerUserId: scope.userId }, registry)
      caseId = (await createCase(request, token, {
        reference,
        title: caseTitle,
        clientCompanyId: companyId,
        sourceInteractionId: meetingId,
      }, registry)).id
      documentId = await createDocument(request, token, `TC-LEGAL-005 NDA ${stamp}`, registry)
      matterId = await attachDocument(request, token, caseId, documentId, registry)

      await login(page, 'admin')
      await page.goto('/backend/calendar', { waitUntil: 'domcontentloaded' })
      await expect(page.getByRole('radiogroup', { name: 'Calendar view' })).toBeVisible({ timeout: 30_000 })
      await expect(page.getByText('Loading calendar…')).toBeHidden({ timeout: 30_000 })
      if (mondayOf(scheduledAt).getTime() !== mondayOf(now).getTime()) {
        await page.getByRole('button', { name: /next/i }).first().click()
      }

      const block = page.getByRole('button', { name: new RegExp(`^${escapeRegExp(meetingTitle)}, `) })
      await expect(block).toBeVisible({ timeout: 30_000 })
      await block.click()
      const peek = page.locator('[data-slot="popover-content"][data-state="open"]')
      await peek.getByRole('button', { name: 'Edit', exact: true }).click()

      const editor = page.getByRole('dialog')
      const panel = editor.getByTestId('legal-meeting-panel')
      await expect(panel).toBeVisible({ timeout: 30_000 })
      const linked = panel.getByTestId('legal-meeting-linked-case')
      await expect(linked.getByText(reference)).toBeVisible({ timeout: 30_000 })
      await expect(linked.getByText(caseTitle)).toBeVisible()
      await expect(linked.getByTestId('legal-meeting-open-case')).toHaveAttribute('href', `/backend/legal_review/cases/${caseId}`)
      await expect(linked.getByTestId('legal-meeting-open-review')).toHaveAttribute('href', `/backend/documents/${documentId}`)

      await linked.getByTestId('legal-meeting-open-case').click()
      await expect(page).toHaveURL(new RegExp(`/backend/legal_review/cases/${caseId}$`))
      await expect(page.getByTestId('legal-case-detail').getByRole('heading', { name: caseTitle })).toBeVisible({ timeout: 30_000 })
    } finally {
      await cleanupRegistered(registry)
    }
  })
})
