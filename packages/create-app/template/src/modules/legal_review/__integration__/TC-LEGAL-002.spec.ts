import { expect, test } from '@playwright/test'
import { apiRequest, getAuthToken } from '@open-mercato/core/helpers/integration/api'
import { getTokenScope } from '@open-mercato/core/helpers/integration/generalFixtures'
import { OPTIMISTIC_LOCK_HEADER_NAME } from '@open-mercato/shared/lib/crud/optimistic-lock-headers'
import { CASES_PATH, cleanupRegistered, createCleanupRegistry, createCase, createCompany, createMeeting, listCases, uniqueStamp } from './legalCaseFixtures'

/**
 * TC-LEGAL-002: legal case CRUD API — client snapshot, filters by client
 * company and source meeting, optimistic locking and soft delete.
 */

export const integrationMeta = {
  dependsOnModules: ['legal_review', 'customers'],
}

test.describe('TC-LEGAL-002: legal case CRUD API', () => {
  const registry = createCleanupRegistry()
  test.afterAll(async () => {
    await cleanupRegistered(registry)
  })

  test('creates, filters, updates with optimistic locking and deletes cases', async ({ request }) => {
    const stamp = uniqueStamp()
    let token: string | null = null
    let companyId: string | null = null
    let otherCompanyId: string | null = null
    let meetingId: string | null = null
    let caseId: string | null = null
    let otherCaseId: string | null = null
    try {
      token = await getAuthToken(request, 'admin')
      const scope = getTokenScope(token)
      companyId = await createCompany(request, token, `TC-LEGAL-002 Client ${stamp}`, registry)
      otherCompanyId = await createCompany(request, token, `TC-LEGAL-002 Other ${stamp}`, registry)
      meetingId = await createMeeting(request, token, {
        companyId,
        title: `TC-LEGAL-002 meeting ${stamp}`,
        scheduledAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
      }, registry)

      const invalid = await apiRequest(request, 'POST', CASES_PATH, {
        token,
        data: { reference: 'LC-X', title: 'Bad', clientCompanyId: companyId, status: 'archived' },
      })
      expect(invalid.status(), 'an unknown status is rejected').toBe(400)

      const unknownClient = await apiRequest(request, 'POST', CASES_PATH, {
        token,
        data: { reference: 'LC-X', title: 'Bad', clientCompanyId: meetingId },
      })
      expect(unknownClient.status(), 'a client that is not a CRM company is rejected').toBe(400)

      const createdCase = await createCase(request, token, {
        reference: `LC-${stamp}`.slice(0, 40),
        title: 'Joint analytics NDA',
        description: 'Prepare the NDA before data is shared.',
        clientCompanyId: companyId,
        responsibleUserId: scope.userId,
        practiceArea: 'commercial',
        sourceInteractionId: meetingId,
      }, registry)
      caseId = createdCase.id
      otherCaseId = (await createCase(request, token, {
        reference: `LC-B-${stamp}`.slice(0, 40),
        title: 'Other client case',
        clientCompanyId: otherCompanyId,
      }, registry)).id

      const byClient = await listCases(request, token, `clientCompanyId=${companyId}`)
      expect(byClient.items?.map((item) => item.id)).toEqual([caseId])
      const item = byClient.items?.[0]
      expect(item).toMatchObject({
        clientCompanyId: companyId,
        clientName: `TC-LEGAL-002 Client ${stamp}`,
        status: 'intake',
        practiceArea: 'commercial',
        sourceInteractionId: meetingId,
      })
      expect(item?.updatedAt, 'the list returns updatedAt for optimistic locking').toBeTruthy()

      const byMeeting = await listCases(request, token, `sourceInteractionId=${meetingId}`)
      expect(byMeeting.items?.map((entry) => entry.id)).toEqual([caseId])

      const updated = await apiRequest(request, 'PUT', CASES_PATH, {
        token,
        data: { id: caseId, status: 'in_progress' },
        headers: { [OPTIMISTIC_LOCK_HEADER_NAME]: item?.updatedAt as string },
      })
      expect(updated.status(), 'PUT with the current version should return 200').toBe(200)

      const stale = await apiRequest(request, 'PUT', CASES_PATH, {
        token,
        data: { id: caseId, status: 'closed' },
        headers: { [OPTIMISTIC_LOCK_HEADER_NAME]: '2000-01-01T00:00:00.000Z' },
      })
      expect(stale.status(), 'PUT with a stale version should return 409').toBe(409)

      const afterUpdate = await listCases(request, token, `id=${caseId}`)
      expect(afterUpdate.items?.[0]?.status, 'the stale write did not apply').toBe('in_progress')

      const deleted = await apiRequest(request, 'DELETE', `${CASES_PATH}?id=${encodeURIComponent(caseId)}`, { token })
      expect(deleted.status(), 'DELETE legal case should return 200').toBe(200)
      caseId = null
      const afterDelete = await listCases(request, token, `clientCompanyId=${companyId}`)
      expect(afterDelete.items ?? [], 'a deleted case is no longer listed').toHaveLength(0)
    } finally {
      await cleanupRegistered(registry)
    }
  })
})
