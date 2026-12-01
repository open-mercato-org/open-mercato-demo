import { expect, test } from '@playwright/test'
import { apiRequest, getAuthToken } from '@open-mercato/core/helpers/integration/api'
import { readJsonSafe } from '@open-mercato/core/helpers/integration/generalFixtures'
import {
  TEST_PASSWORD,
  cleanupFixture,
  createStrategyWithHooks,
  createUserWithFeatures,
  newFixture,
  postAction,
} from '../../outreach/__integration__/helpers'
import { AGENT_TEST_TIMEOUT_MS, createChampion, deleteCompanies, listItems, startProcess, waitForRun } from './helpers'

const FORBIDDEN = ['outreach.drafts.approve', 'outreach.touches.log', 'outreach.drafts.manage', 'customers.people.manage', 'customers.companies.manage']
const AGENT_ROLES = ['agent:bizdev_agents.company_scout.writer', 'agent:bizdev_agents.company_researcher.writer', 'agent:bizdev_agents.message_drafter.writer']

test.describe('TC-BIZDEV-AG-005: agent principals cannot approve or log', () => {
  test('principal roles hold no approve/touch feature and a drafter-equivalent caller gets 403', async ({ request }) => {
    test.setTimeout(AGENT_TEST_TIMEOUT_MS)
    const token = await getAuthToken(request, 'admin')
    const superadminToken = await getAuthToken(request, 'superadmin')
    const fixture = newFixture()
    const prospectIds: string[] = []
    const companyIds: string[] = []
    try {
      await createStrategyWithHooks(request, token, fixture)
      const champion = await createChampion(request, token, fixture, `TC Gate Logistics ${fixture.stamp}`)
      prospectIds.push(champion.prospectId)
      companyIds.push(champion.companyId)
      await startProcess(request, token, `/prospects/${champion.prospectId}/draft`)
      const run = await waitForRun(request, token, { prospectIds: champion.prospectId }, { kind: 'prospect', id: champion.prospectId })
      expect(run.status, JSON.stringify(run)).toBe('done')

      for (const roleName of AGENT_ROLES) {
        const roles = await listItems<{ id: string; name: string }>(request, superadminToken, `/api/auth/roles?search=${encodeURIComponent(roleName)}&pageSize=10`)
        const role = roles.find((entry) => entry.name === roleName)
        expect(role, `principal role ${roleName}`).toBeTruthy()
        const aclResponse = await apiRequest(request, 'GET', `/api/auth/roles/acl?roleId=${role!.id}`, { token: superadminToken })
        const acl = (await readJsonSafe<{ features?: string[]; isSuperAdmin?: boolean }>(aclResponse)) ?? {}
        expect(acl.isSuperAdmin ?? false).toBe(false)
        for (const feature of FORBIDDEN) expect(acl.features ?? []).not.toContain(feature)
      }

      const drafter = await createUserWithFeatures(request, token, fixture, 'drafter', [
        'bizdev_playbooks.strategies.view',
        'bizdev_playbooks.hooks.view',
        'prospects.view',
        'outreach.view',
        'outreach.drafts.create',
      ])
      const drafterToken = await getAuthToken(request, drafter.email, TEST_PASSWORD)
      const drafts = await listItems<{ id: string }>(request, token, `/api/outreach/drafts?prospectId=${champion.prospectId}&pageSize=10`)
      expect(drafts).toHaveLength(1)
      const approve = await postAction(request, drafterToken, `/api/outreach/drafts/${drafts[0].id}/approve`)
      expect(approve.status).toBe(403)
      const touch = await postAction(request, drafterToken, '/api/outreach/touches', {
        prospectId: champion.prospectId,
        channel: 'linkedin',
        action: 'connection_request',
        draftId: drafts[0].id,
      })
      expect(touch.status).toBe(403)
    } finally {
      await cleanupFixture(request, token, fixture, prospectIds)
      await deleteCompanies(request, token, companyIds)
    }
  })
})
