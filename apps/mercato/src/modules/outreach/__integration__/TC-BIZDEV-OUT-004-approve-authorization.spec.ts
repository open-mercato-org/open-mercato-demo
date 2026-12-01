import { expect, test } from '@playwright/test'
import { getAuthToken } from '@open-mercato/core/helpers/integration/api'
import {
  TEST_PASSWORD,
  cleanupFixture,
  createDraft,
  createProspect,
  createStrategyWithHooks,
  createUserWithFeatures,
  newFixture,
  postAction,
  readDraft,
} from './helpers'

const OPERATOR_FEATURES = ['prospects.view', 'prospects.facts.confirm', 'outreach.view', 'outreach.drafts.create', 'outreach.drafts.manage', 'outreach.drafts.approve', 'outreach.touches.log']
const AGENT_FEATURES = ['outreach.view', 'outreach.drafts.create', 'prospects.view']

test.describe('TC-BIZDEV-OUT-004: approval gate', () => {
  test('the delegated operator approves; another owner gets 403; an agent principal cannot approve', async ({ request }) => {
    test.slow()
    const adminToken = await getAuthToken(request, 'admin')
    const fixture = newFixture()
    const prospectIds: string[] = []
    try {
      const hooks = await createStrategyWithHooks(request, adminToken, fixture)
      const setup = await createProspect(request, adminToken, fixture, hooks)
      prospectIds.push(setup.prospectId)
      const operator = await createUserWithFeatures(request, adminToken, fixture, 'operator', OPERATOR_FEATURES)
      const otherOwner = await createUserWithFeatures(request, adminToken, fixture, 'owner', OPERATOR_FEATURES)
      const agent = await createUserWithFeatures(request, adminToken, fixture, 'agent', AGENT_FEATURES)

      const delegate = await postAction(request, adminToken, `/api/prospects/prospects/${setup.prospectId}/delegate`, { operatorUserId: operator.userId })
      expect(delegate.status, JSON.stringify(delegate.body)).toBe(200)

      const created = await createDraft(request, adminToken, {
        prospectId: setup.prospectId,
        hookId: setup.hookId,
        channel: 'linkedin_dm',
        body: 'Hi Anna, a carrier cut dispatch planning time by −32%.',
        factsUsed: [setup.confirmedFactId],
      })
      expect(created.status, JSON.stringify(created.body)).toBe(201)
      const draftId = String(created.body.id)

      const agentToken = await getAuthToken(request, agent.email, TEST_PASSWORD)
      const agentApprove = await postAction(request, agentToken, `/api/outreach/drafts/${draftId}/approve`)
      expect(agentApprove.status).toBe(403)

      const otherToken = await getAuthToken(request, otherOwner.email, TEST_PASSWORD)
      const otherApprove = await postAction(request, otherToken, `/api/outreach/drafts/${draftId}/approve`)
      expect(otherApprove.status).toBe(403)
      expect(otherApprove.body.code).toBe('not_owner_or_operator')

      const operatorToken = await getAuthToken(request, operator.email, TEST_PASSWORD)
      const approved = await postAction(request, operatorToken, `/api/outreach/drafts/${draftId}/approve`)
      expect(approved.status, JSON.stringify(approved.body)).toBe(200)
      const draft = await readDraft(request, adminToken, draftId)
      expect(draft.status).toBe('approved')
      expect(draft.approvedByUserId).toBe(operator.userId)
    } finally {
      await cleanupFixture(request, adminToken, fixture, prospectIds)
    }
  })
})
