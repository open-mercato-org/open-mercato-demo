import { expect, test } from '@playwright/test'
import { getAuthToken } from '@open-mercato/core/helpers/integration/api'
import {
  createPipelineFixture,
  createPipelineStageFixture,
  deleteEntityByBody,
} from '@open-mercato/core/helpers/integration/crmFixtures'
import {
  cleanupCrm,
  cleanupProjectGraph,
  createCrmFixtures,
  createDealInPipeline,
  currentUserId,
  drainEvents,
  ensureBizdevPipeline,
  listProjectsForDeal,
  readCompanyLifecycle,
  setDealStatus,
  uniqueStamp,
} from './helpers'

test.describe('TC-BIZDEV-DP-003: deals won outside the BizDev pipeline', () => {
  test('creates no project and leaves the company lifecycle alone', async ({ request }) => {
    test.slow()
    const token = await getAuthToken(request, 'admin')
    const ownerUserId = currentUserId(token)
    const stamp = uniqueStamp()
    let companyId: string | null = null
    let personId: string | null = null
    let dealId: string | null = null
    let pipelineId: string | null = null
    let stageId: string | null = null
    let strayProjectId: string | null = null
    try {
      await ensureBizdevPipeline(request, token)
      pipelineId = await createPipelineFixture(request, token, { name: `QA Other ${stamp}` })
      stageId = await createPipelineStageFixture(request, token, { pipelineId, label: 'QA stage' })
      const crm = await createCrmFixtures(request, token, stamp)
      companyId = crm.companyId
      personId = crm.personId
      const lifecycleBefore = await readCompanyLifecycle(request, token, companyId)
      dealId = await createDealInPipeline(request, token, {
        title: `QA other pipeline deal ${stamp}`,
        pipelineId,
        pipelineStageId: stageId,
        ownerUserId,
        companyId,
        personId,
      })

      await setDealStatus(request, token, dealId, 'win')
      await drainEvents()
      await new Promise((resolve) => setTimeout(resolve, 2_000))
      await drainEvents()

      const projects = await listProjectsForDeal(request, token, dealId)
      strayProjectId = projects[0]?.id ?? null
      expect(projects).toHaveLength(0)
      expect(await readCompanyLifecycle(request, token, companyId)).toBe(lifecycleBefore)
    } finally {
      await cleanupProjectGraph(request, token, strayProjectId)
      await cleanupCrm(request, token, { dealIds: [dealId], personId, companyId })
      await deleteEntityByBody(request, token, '/api/customers/pipeline-stages', stageId)
      await deleteEntityByBody(request, token, '/api/customers/pipelines', pipelineId)
    }
  })
})
