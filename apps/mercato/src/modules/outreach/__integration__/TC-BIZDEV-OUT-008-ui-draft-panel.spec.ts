import { expect, test } from '@playwright/test'
import { getAuthToken } from '@open-mercato/core/helpers/integration/api'
import { login } from '@open-mercato/core/helpers/integration/auth'
import { cleanupFixture, createDraft, createProspect, createStrategyWithHooks, newFixture, readDraft } from './helpers'

test.describe('TC-BIZDEV-OUT-008: draft panel UI', () => {
  test('counter, inline guard error, approve, copy and log as sent', async ({ page, request, context }) => {
    test.slow()
    const token = await getAuthToken(request, 'admin')
    const fixture = newFixture()
    const prospectIds: string[] = []
    try {
      const hooks = await createStrategyWithHooks(request, token, fixture)
      const setup = await createProspect(request, token, fixture, hooks)
      prospectIds.push(setup.prospectId)
      const body = 'Hi Anna, a carrier cut dispatch planning time by −32%. Happy to connect.'
      const created = await createDraft(request, token, {
        prospectId: setup.prospectId,
        hookId: setup.hookId,
        channel: 'linkedin_connection_note',
        body,
        factsUsed: [setup.confirmedFactId],
      })
      expect(created.status, JSON.stringify(created.body)).toBe(201)
      const draftId = String(created.body.id)

      await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => undefined)
      await login(page, 'admin')
      await page.goto(`/backend/outreach/prospects/${setup.prospectId}`)
      const panel = page.locator(`[data-testid="outreach-draft-panel"][data-channel="linkedin_connection_note"]`).first()
      await expect(panel).toBeVisible()
      await expect(panel.getByTestId('outreach-draft-counter')).toHaveText(`${Array.from(body).length} / 299`)

      await panel.getByTestId('outreach-draft-edit').click()
      await panel.getByTestId('outreach-draft-body').fill('Hi Anna, a carrier cut dispatch planning time by 45%.')
      await panel.getByTestId('outreach-draft-save').click()
      await expect(panel.getByTestId('outreach-draft-error')).toContainText('45%')

      await panel.getByTestId('outreach-draft-body').fill(body)
      await panel.getByTestId('outreach-draft-save').click()
      await expect(panel.getByTestId('outreach-draft-error')).toHaveCount(0)

      await panel.getByTestId('outreach-draft-approve').click()
      await expect(panel.getByTestId('outreach-draft-copy')).toBeVisible()
      await panel.getByTestId('outreach-draft-copy').click()

      await panel.getByTestId('outreach-draft-log').click()
      const dialog = page.getByTestId('outreach-touch-dialog')
      await expect(dialog).toBeVisible()
      await dialog.locator('#outreach-touch-text').press(process.platform === 'darwin' ? 'Meta+Enter' : 'Control+Enter')
      await expect(dialog).toHaveCount(0)

      await expect(page.getByTestId('outreach-state-badge')).toHaveAttribute('data-state', 'awaiting_connection')
      const draft = await readDraft(request, token, draftId)
      expect(draft.status).toBe('sent')
    } finally {
      await cleanupFixture(request, token, fixture, prospectIds)
    }
  })
})
