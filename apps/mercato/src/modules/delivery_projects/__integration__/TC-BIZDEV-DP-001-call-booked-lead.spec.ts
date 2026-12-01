import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { getAuthToken } from '@open-mercato/core/helpers/integration/api'
import {
  cleanupCrm,
  convertCall,
  createCrmFixtures,
  currentUserId,
  ensureBizdevPipeline,
  readCompanyLifecycle,
  readDeal,
  uniqueStamp,
} from './helpers'

test.describe('TC-BIZDEV-DP-001: booked call creates a BizDev lead', () => {
  test('creates a deal at stage Lead in BizDev with owner and links, and does not duplicate it', async ({ request }) => {
    const token = await getAuthToken(request, 'admin')
    const ownerUserId = currentUserId(token)
    const stamp = uniqueStamp()
    let companyId: string | null = null
    let personId: string | null = null
    let dealId: string | null = null
    try {
      const pipeline = await ensureBizdevPipeline(request, token)
      const crm = await createCrmFixtures(request, token, stamp)
      companyId = crm.companyId
      personId = crm.personId
      const call = { personId, companyId, ownerUserId, touchId: randomUUID(), prospectId: randomUUID() }

      const first = await convertCall(request, token, call)
      expect(first.status).toBe(201)
      expect(first.body.outcome).toBe('created_deal')
      dealId = first.body.dealId ?? null
      expect(dealId).toBeTruthy()

      const detail = await readDeal(request, token, dealId as string)
      expect(detail.deal?.pipelineId).toBe(pipeline.pipelineId)
      expect(detail.deal?.pipelineStageId).toBe(pipeline.leadStageId)
      expect(detail.deal?.ownerUserId).toBe(ownerUserId)
      expect(detail.deal?.source).toBe('bizdev_outreach')
      expect((detail.people ?? []).map((entry) => entry.id)).toContain(personId)
      expect((detail.companies ?? []).map((entry) => entry.id)).toContain(companyId)
      expect(await readCompanyLifecycle(request, token, companyId)).toBe('opportunity')

      const replay = await convertCall(request, token, call)
      expect(replay.status).toBe(200)
      expect(replay.body.outcome).toBe('already_linked')
      expect(replay.body.dealId).toBe(dealId)

      const newTouch = await convertCall(request, token, { ...call, touchId: randomUUID() })
      expect(newTouch.body.dealId).toBe(dealId)
      expect(newTouch.body.outcome).toBe('already_linked')
    } finally {
      await cleanupCrm(request, token, { dealIds: [dealId], personId, companyId })
    }
  })
})
