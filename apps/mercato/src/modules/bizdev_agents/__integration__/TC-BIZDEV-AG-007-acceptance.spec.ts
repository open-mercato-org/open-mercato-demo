import { expect, test } from '@playwright/test'
import { apiRequest, getAuthToken } from '@open-mercato/core/helpers/integration/api'
import { getTokenScope } from '@open-mercato/core/helpers/integration/generalFixtures'
import { deleteEntityIfExists } from '@open-mercato/core/helpers/integration/crmFixtures'
import { cleanupFixture, createStrategyWithHooks, logTouch, newFixture, postAction } from '../../outreach/__integration__/helpers'
import {
  cleanupProjectGraph,
  convertCall,
  ensureBizdevPipeline,
  setDealStatus,
  waitForProject,
} from '../../delivery_projects/__integration__/helpers'
import { deleteCompanies, deletePeopleOfCompany, drainPipelineQueues, listItems, readHistory, startProcess, waitForRun } from './helpers'

type Profile = { customerCompanyId: string }
type Prospect = { id: string; customerPersonId: string; band: string | null }
type Seat = { rank: number; customerPersonId: string }

test.describe('TC-BIZDEV-AG-007: acceptance — strategy to project with one approval', () => {
  test('scout → research → score → match → draft → approve → log → call booked → deal won → project, every step audited', async ({ request }) => {
    test.slow()
    test.setTimeout(10 * 60_000)
    const token = await getAuthToken(request, 'admin')
    const { userId } = getTokenScope(token)
    const fixture = newFixture()
    const companyIds = new Set<string>()
    const prospectIds: string[] = []
    let projectId: string | null = null
    let dealId: string | null = null
    try {
      await ensureBizdevPipeline(request, token)
      await createStrategyWithHooks(request, token, fixture)
      const strategyId = String(fixture.strategyId)
      await startProcess(request, token, `/strategies/${strategyId}/scout`)
      expect((await waitForRun(request, token, { strategyId }, { kind: 'strategy', id: strategyId })).status).toBe('done')
      const profiles = await listItems<Profile>(request, token, `/api/prospects/companies?strategyId=${strategyId}&pageSize=50`)
      for (const profile of profiles) companyIds.add(profile.customerCompanyId)
      const companyId = profiles[0].customerCompanyId

      await startProcess(request, token, `/companies/${companyId}/research`, { strategyId })
      expect((await waitForRun(request, token, { companyId }, { kind: 'company', id: companyId })).status).toBe('done')
      const seats = await listItems<Seat>(request, token, `/api/prospects/seats?customerCompanyId=${companyId}&pageSize=10`)
      const champion = seats.find((seat) => seat.rank === 1)
      expect(champion).toBeTruthy()
      const prospects = await listItems<Prospect>(request, token, `/api/prospects/prospects?customerCompanyId=${companyId}&pageSize=10`)
      const prospect = prospects.find((entry) => entry.customerPersonId === champion!.customerPersonId)
      expect(prospect).toBeTruthy()
      prospectIds.push(prospect!.id)
      await apiRequest(request, 'POST', `/api/prospects/prospects/${prospect!.id}/take-over`, { token, data: { reason: 'Acceptance owner' } })

      await startProcess(request, token, `/prospects/${prospect!.id}/draft`)
      const drafted = await waitForRun(request, token, { prospectIds: prospect!.id }, { kind: 'prospect', id: prospect!.id })
      expect(drafted.status, JSON.stringify(drafted)).toBe('done')
      const drafts = await listItems<{ id: string; channel: string }>(request, token, `/api/outreach/drafts?prospectId=${prospect!.id}&pageSize=10`)
      expect(drafts).toHaveLength(1)

      const approve = await postAction(request, token, `/api/outreach/drafts/${drafts[0].id}/approve`)
      expect(approve.status, JSON.stringify(approve.body)).toBe(200)
      const sent = await logTouch(request, token, { prospectId: prospect!.id, draftId: drafts[0].id, channel: 'linkedin', action: 'connection_request' })
      expect([200, 201], JSON.stringify(sent.body)).toContain(sent.status)
      const touchId = String(sent.body.id)
      const accepted = await postAction(request, token, `/api/outreach/touches/${touchId}/outcome`, { outcome: 'call_booked' })
      expect(accepted.status, JSON.stringify(accepted.body)).toBe(200)

      await drainPipelineQueues()
      const lead = await convertCall(request, token, {
        personId: champion!.customerPersonId,
        companyId,
        ownerUserId: userId,
        touchId,
        prospectId: prospect!.id,
      })
      dealId = lead.body.dealId ?? null
      expect(dealId).toBeTruthy()
      await setDealStatus(request, token, dealId as string, 'win')
      const project = await waitForProject(request, token, dealId as string, 180_000)
      projectId = project.id
      expect(project.customerCompanyId).toBe(companyId)

      const history = await readHistory(request, token, { personId: champion!.customerPersonId })
      const agentRows = history.filter((row) => row.actorKind === 'agent')
      const personRows = history.filter((row) => row.actorKind === 'person')
      expect(agentRows.map((row) => row.agentId)).toEqual(
        expect.arrayContaining(['bizdev_agents.company_scout', 'bizdev_agents.company_researcher', 'bizdev_agents.message_drafter']),
      )
      for (const row of agentRows) expect(row.onBehalfOfUserId).toBe(userId)
      expect(personRows.map((row) => row.commandId)).toEqual(expect.arrayContaining(['outreach.draft.approve', 'outreach.touch.log']))
    } finally {
      await cleanupProjectGraph(request, token, projectId)
      await deleteEntityIfExists(request, token, '/api/customers/deals', dealId)
      await cleanupFixture(request, token, fixture, prospectIds)
      for (const companyId of companyIds) await deletePeopleOfCompany(request, token, companyId)
      await deleteCompanies(request, token, companyIds)
    }
  })
})
