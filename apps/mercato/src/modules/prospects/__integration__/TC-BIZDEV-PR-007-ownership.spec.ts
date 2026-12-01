import { expect, test } from '@playwright/test'
import { apiRequest, getAuthToken } from '@open-mercato/core/helpers/integration/api'
import { readJsonSafe } from '@open-mercato/core/helpers/integration/generalFixtures'
import {
  PROSPECTS_API,
  WORK_LIST_API,
  addCompany,
  cleanupFixture,
  connectionsCsv,
  createFixture,
  createPublishedStrategy,
  createScopedUser,
  importConnections,
  readProspect,
  setSeatOk,
} from './helpers'

const OWNER_FEATURES = [
  'prospects.view',
  'prospects.ownership.take_over',
  'prospects.ownership.delegate',
  'prospects.warmth.set',
  'prospects.connections.import',
]

test.describe('TC-BIZDEV-PR-007: take over, reassign and delegate', () => {
  test('refuses a take-over when not warmer, lets the warmer colleague and the manager take over, delegates to an operator', async ({ request }) => {
    test.slow()
    const adminToken = await getAuthToken(request, 'admin')
    const fixture = createFixture()
    try {
      const { strategyId } = await createPublishedStrategy(request, adminToken, fixture)
      const company = await addCompany(request, adminToken, fixture, {
        strategyId,
        name: `TC Owners ${fixture.stamp}`,
        domain: `tc-owners-${fixture.stamp}.example`,
      })
      const profileUrl = `https://www.linkedin.com/in/olga-owner-${fixture.stamp}`
      const seat = await setSeatOk(request, adminToken, fixture, {
        customerCompanyId: company.customerCompanyId,
        strategyId,
        rank: 1,
        seatTitle: 'COO',
        firstName: 'Olga',
        lastName: `Owner${fixture.stamp}`,
        profileUrl,
      })
      const ownerA = await createScopedUser(request, adminToken, fixture, 'owner-a', OWNER_FEATURES)
      const ownerB = await createScopedUser(request, adminToken, fixture, 'owner-b', OWNER_FEATURES)
      const operator = await createScopedUser(request, adminToken, fixture, 'operator', ['prospects.view', 'prospects.facts.confirm', 'prospects.connections.import'])
      const viewer = await createScopedUser(request, adminToken, fixture, 'viewer', ['prospects.view'])

      const assign = await apiRequest(request, 'POST', `${PROSPECTS_API}/${seat.prospectId}/take-over`, {
        token: adminToken,
        data: { reason: 'Initial assignment', ownerUserId: ownerA.userId },
      })
      expect(assign.status(), await assign.text()).toBe(200)
      expect((await readProspect(request, adminToken, seat.prospectId)).ownerUserId).toBe(ownerA.userId)

      const missingReason = await apiRequest(request, 'POST', `${PROSPECTS_API}/${seat.prospectId}/take-over`, { token: ownerB.token, data: {} })
      expect(missingReason.status()).toBe(400)

      const notWarmer = await apiRequest(request, 'POST', `${PROSPECTS_API}/${seat.prospectId}/take-over`, {
        token: ownerB.token,
        data: { reason: 'I want this one' },
      })
      expect(notWarmer.status()).toBe(403)
      expect((await readJsonSafe<{ code?: string }>(notWarmer))?.code).toBe('not_warmer')

      const forbiddenReassign = await apiRequest(request, 'POST', `${PROSPECTS_API}/${seat.prospectId}/take-over`, {
        token: ownerB.token,
        data: { reason: 'Give it to the viewer', ownerUserId: viewer.userId },
      })
      expect(forbiddenReassign.status()).toBe(403)

      await importConnections(
        request,
        ownerB.token,
        fixture,
        connectionsCsv([{ firstName: 'Olga', lastName: `Owner${fixture.stamp}`, url: profileUrl, company: 'Elsewhere', position: 'COO' }]),
      )
      const warmer = await apiRequest(request, 'POST', `${PROSPECTS_API}/${seat.prospectId}/take-over`, {
        token: ownerB.token,
        data: { reason: 'We worked together at Elsewhere' },
      })
      expect(warmer.status(), await warmer.text()).toBe(200)
      expect((await readProspect(request, adminToken, seat.prospectId)).ownerUserId).toBe(ownerB.userId)

      const back = await apiRequest(request, 'POST', `${PROSPECTS_API}/${seat.prospectId}/take-over`, {
        token: ownerA.token,
        data: { reason: 'I want it back' },
      })
      expect(back.status()).toBe(403)

      const managerReassign = await apiRequest(request, 'POST', `${PROSPECTS_API}/${seat.prospectId}/take-over`, {
        token: adminToken,
        data: { reason: 'Territory change', ownerUserId: ownerA.userId },
      })
      expect(managerReassign.status(), await managerReassign.text()).toBe(200)

      const notOperator = await apiRequest(request, 'POST', `${PROSPECTS_API}/${seat.prospectId}/delegate`, {
        token: ownerA.token,
        data: { operatorUserId: viewer.userId },
      })
      expect(notOperator.status()).toBe(422)
      expect((await readJsonSafe<{ code?: string }>(notOperator))?.code).toBe('not_operator')

      const notOwner = await apiRequest(request, 'POST', `${PROSPECTS_API}/${seat.prospectId}/delegate`, {
        token: ownerB.token,
        data: { operatorUserId: operator.userId },
      })
      expect(notOwner.status()).toBe(403)

      const delegate = await apiRequest(request, 'POST', `${PROSPECTS_API}/${seat.prospectId}/delegate`, {
        token: ownerA.token,
        data: { operatorUserId: operator.userId },
      })
      expect(delegate.status(), await delegate.text()).toBe(200)
      const delegated = await readProspect(request, adminToken, seat.prospectId)
      expect(delegated.operatorUserId).toBe(operator.userId)
      expect(delegated.ownerUserId).toBe(ownerA.userId)

      const operatorList = await apiRequest(request, 'GET', `${WORK_LIST_API}?tab=next&pageSize=100`, { token: operator.token })
      const operatorBody = await readJsonSafe<{ items?: Array<{ id: string }> }>(operatorList)
      expect(operatorList.status()).toBe(200)
      expect(operatorBody?.items?.some((item) => item.id === seat.prospectId)).toBe(true)
    } finally {
      await cleanupFixture(request, adminToken, fixture)
    }
  })
})
