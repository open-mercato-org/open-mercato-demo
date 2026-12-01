import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { getAuthToken } from '@open-mercato/core/helpers/integration/api'
import { login } from '@open-mercato/core/helpers/integration/auth'
import {
  cleanupCrm,
  cleanupProjectGraph,
  convertCall,
  createCrmFixtures,
  currentUserId,
  ensureBizdevPipeline,
  listMilestones,
  setDealStatus,
  uniqueStamp,
  waitForProject,
} from './helpers'

test.describe('TC-BIZDEV-DP-004: delivery project UI', () => {
  test('completes milestones on the project page and shows the project card on the deal page', async ({ page, request }) => {
    test.slow()
    const token = await getAuthToken(request, 'admin')
    const ownerUserId = currentUserId(token)
    const stamp = uniqueStamp()
    let companyId: string | null = null
    let personId: string | null = null
    let dealId: string | null = null
    let projectId: string | null = null
    try {
      await ensureBizdevPipeline(request, token)
      const crm = await createCrmFixtures(request, token, stamp)
      companyId = crm.companyId
      personId = crm.personId
      const lead = await convertCall(request, token, { personId, companyId, ownerUserId, touchId: randomUUID(), prospectId: randomUUID() })
      dealId = lead.body.dealId as string
      await setDealStatus(request, token, dealId, 'win')
      const project = await waitForProject(request, token, dealId)
      projectId = project.id
      const milestones = await listMilestones(request, token, project.id)
      expect(milestones.length).toBeGreaterThan(0)

      await login(page, 'admin')
      await page.goto(`/backend/delivery-projects/${project.id}`, { waitUntil: 'commit' })
      const checklist = page.getByTestId('delivery-project-milestones')
      await expect(checklist).toBeVisible({ timeout: 20_000 })
      const firstRow = checklist.locator('li').first()
      await expect(firstRow).toContainText(milestones[0].title)
      await firstRow.getByRole('button', { name: 'Complete' }).click()
      await expect(firstRow.getByRole('button', { name: 'Reopen' })).toBeVisible({ timeout: 15_000 })
      await expect(firstRow).toContainText('Done')

      const afterComplete = await listMilestones(request, token, project.id)
      expect(afterComplete[0].status).toBe('done')

      await firstRow.getByRole('button', { name: 'Reopen' }).click()
      await expect(firstRow.getByRole('button', { name: 'Complete' })).toBeVisible({ timeout: 15_000 })
      expect((await listMilestones(request, token, project.id))[0].status).toBe('open')

      await page.goto(`/backend/customers/deals/${dealId}`, { waitUntil: 'commit' })
      const card = page.getByTestId('deal-project-card')
      await expect(card).toBeVisible({ timeout: 20_000 })
      await expect(card).toContainText(project.name)
      await expect(card.getByRole('link', { name: 'Open project' })).toHaveAttribute('href', `/backend/delivery-projects/${project.id}`)
    } finally {
      await cleanupProjectGraph(request, token, projectId)
      await cleanupCrm(request, token, { dealIds: [dealId], personId, companyId })
    }
  })
})
