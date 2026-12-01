import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { getAuthToken } from '@open-mercato/core/helpers/integration/api'
import {
  addDays,
  cleanupCrm,
  cleanupProjectGraph,
  convertCall,
  createCrmFixtures,
  currentUserId,
  drainEvents,
  ensureBizdevPipeline,
  listMembers,
  listMilestones,
  listProjectsForDeal,
  readCompanyLifecycle,
  setDealStatus,
  uniqueStamp,
  waitForProject,
} from './helpers'

test.describe('TC-BIZDEV-DP-002: won BizDev deal becomes an account and a project', () => {
  test('sets lifecycle customer, creates the project with team and dated milestones, idempotently', async ({ request }) => {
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
      dealId = lead.body.dealId ?? null
      expect(dealId).toBeTruthy()

      await setDealStatus(request, token, dealId as string, 'win')
      const project = await waitForProject(request, token, dealId as string)
      projectId = project.id

      expect(await readCompanyLifecycle(request, token, companyId)).toBe('customer')
      expect(project.status).toBe('planned')
      expect(project.customerCompanyId).toBe(companyId)
      expect(project.customerPersonId).toBe(personId)
      expect(project.ownerUserId).toBe(ownerUserId)
      expect(project.name.startsWith('Pilot — ')).toBe(true)
      expect(project.startDate).toBeTruthy()

      const members = await listMembers(request, token, project.id)
      expect(members.find((member) => member.userId === ownerUserId)?.role).toBe('lead')
      expect(members.length).toBeGreaterThanOrEqual(1)
      expect(members.length).toBeLessThanOrEqual(3)

      const milestones = await listMilestones(request, token, project.id)
      expect(milestones.length).toBeGreaterThanOrEqual(1)
      const startDate = project.startDate as string
      if (milestones.length === 4 && milestones[0].title === 'Kick-off') {
        expect(milestones.map((milestone) => milestone.dueDate)).toEqual([
          addDays(startDate, 7),
          addDays(startDate, 21),
          addDays(startDate, 60),
          addDays(startDate, 90),
        ])
      }
      expect(milestones.every((milestone) => milestone.status === 'open')).toBe(true)

      await setDealStatus(request, token, dealId as string, 'open')
      await setDealStatus(request, token, dealId as string, 'win')
      await drainEvents()
      await new Promise((resolve) => setTimeout(resolve, 1_500))
      await drainEvents()
      const projects = await listProjectsForDeal(request, token, dealId as string)
      expect(projects).toHaveLength(1)
      expect(projects[0].id).toBe(project.id)
    } finally {
      await cleanupProjectGraph(request, token, projectId)
      await cleanupCrm(request, token, { dealIds: [dealId], personId, companyId })
    }
  })
})
