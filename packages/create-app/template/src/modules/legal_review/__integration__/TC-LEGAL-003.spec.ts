import { expect, test } from '@playwright/test'
import { apiRequest, getAuthToken } from '@open-mercato/core/helpers/integration/api'
import { readJsonSafe } from '@open-mercato/core/helpers/integration/generalFixtures'
import {
  CASES_PATH,
  MATTERS_PATH,
  attachDocument,
  cleanupRegistered,
  createCleanupRegistry,
  createCase,
  createCompany,
  createDocument,
  uniqueStamp,
} from './legalCaseFixtures'

/**
 * TC-LEGAL-003: attaching documents to a legal case. The attach creates a
 * matter linked to the case that stays `requested` (no agent run starts), the
 * case documents endpoint lists it, and a document cannot be attached twice.
 * The AI review endpoint is only exercised for validation — it never starts a
 * real agent run here.
 */

export const integrationMeta = {
  dependsOnModules: ['legal_review', 'customers', 'documents'],
}

type CaseDocument = { matterId: string; documentId: string; documentTitle: string | null; stage: string; reviewedAt: string | null }

test.describe('TC-LEGAL-003: attach documents to a legal case', () => {
  const registry = createCleanupRegistry()
  test.afterAll(async () => {
    await cleanupRegistered(registry)
  })

  test('attaches documents as unreviewed matters and lists them on the case', async ({ request }) => {
    const stamp = uniqueStamp()
    let token: string | null = null
    let companyId: string | null = null
    let caseId: string | null = null
    let firstDocumentId: string | null = null
    let secondDocumentId: string | null = null
    const matterIds: string[] = []
    try {
      token = await getAuthToken(request, 'admin')
      companyId = await createCompany(request, token, `TC-LEGAL-003 Client ${stamp}`, registry)
      caseId = (await createCase(request, token, {
        reference: `LC-${stamp}`.slice(0, 40),
        title: 'Case with documents',
        clientCompanyId: companyId,
      }, registry)).id
      firstDocumentId = await createDocument(request, token, `TC-LEGAL-003 NDA ${stamp}`, registry)
      secondDocumentId = await createDocument(request, token, `TC-LEGAL-003 SOW ${stamp}`, registry)

      matterIds.push(await attachDocument(request, token, caseId, firstDocumentId, registry))
      matterIds.push(await attachDocument(request, token, caseId, secondDocumentId, registry))

      const duplicate = await apiRequest(request, 'POST', `${CASES_PATH}/${caseId}/documents`, {
        token,
        data: { documentId: firstDocumentId },
      })
      expect(duplicate.status(), 'the same document cannot be attached twice').toBe(409)

      const missingDocument = await apiRequest(request, 'POST', `${CASES_PATH}/${caseId}/documents`, {
        token,
        data: { documentId: '00000000-0000-4000-8000-000000000000' },
      })
      expect(missingDocument.status(), 'an unknown document is rejected').toBe(400)

      const listResponse = await apiRequest(request, 'GET', `${CASES_PATH}/${caseId}/documents`, { token })
      expect(listResponse.status()).toBe(200)
      const list = await readJsonSafe<{ items?: CaseDocument[] }>(listResponse)
      expect(list?.items?.map((item) => item.documentId)).toEqual([firstDocumentId, secondDocumentId])
      for (const item of list?.items ?? []) {
        expect(item.stage, 'attached documents wait for an explicit AI review').toBe('requested')
        expect(item.reviewedAt).toBeNull()
      }
      expect(list?.items?.[0]?.documentTitle).toBe(`TC-LEGAL-003 NDA ${stamp}`)

      const mattersResponse = await apiRequest(request, 'GET', `${MATTERS_PATH}?caseId=${caseId}`, { token })
      const matters = await readJsonSafe<{ items?: Array<{ id: string; caseId: string | null; stage: string }> }>(mattersResponse)
      expect(matters?.items?.map((item) => item.id).sort()).toEqual([...matterIds].sort())
      expect(matters?.items?.every((item) => item.caseId === caseId)).toBe(true)

      const unknownMatter = await apiRequest(request, 'POST', '/api/legal_review/matters/start-review', {
        token,
        data: { matterId: '00000000-0000-4000-8000-000000000000' },
      })
      expect(unknownMatter.status(), 'starting a review for an unknown matter returns 404').toBe(404)
      const invalidBody = await apiRequest(request, 'POST', '/api/legal_review/matters/start-review', { token, data: {} })
      expect(invalidBody.status(), 'the review start validates its body').toBe(400)

      const unknownCase = await apiRequest(request, 'GET', `${CASES_PATH}/00000000-0000-4000-8000-000000000000/documents`, { token })
      expect(unknownCase.status()).toBe(404)
    } finally {
      await cleanupRegistered(registry)
    }
  })
})
