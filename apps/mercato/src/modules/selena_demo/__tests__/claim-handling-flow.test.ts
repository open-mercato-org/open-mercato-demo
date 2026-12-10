import type { CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { aiTools, SELENA_TOOL_IDS } from '../ai-tools'
import { claimCommunicatorResultSchema, type CustomerReplyProposal } from '../data/validators'
import { getSelenaWeather } from '../lib/claimData'
import {
  applyDisposition,
  extractReplyFromProposalPayload,
  planDisposition,
  recordCustomerReply,
  resolveCommandScope,
} from '../lib/workflowCommands'
import { buildMilestoneView, parseMilestonesReached, readWorkflowInsight } from '../lib/claimInsight'
import { buildEvidenceRows, isNavigableSourceRef, readClaimIdFromPath } from '../widgets/injection/claim-insight/helpers'

const CLAIM_ID = '7f8c2a4e-1b2c-4d5e-8f90-1234567890ab'
const scope = { tenantId: 'tenant-1', organizationId: 'org-1' }

const reply: CustomerReplyProposal = {
  language: 'pt',
  subject: 'Reclamação FV/PT/2611/0193',
  body: 'Caro Rui, a espuma foi aplicada a -6 °C...',
  attachments: ['FOAM-PRO65-W'],
  translationPl: { subject: 'Reklamacja FV/PT/2611/0193', body: 'Drogi Rui, piana była aplikowana w -6 °C...' },
}

type BusCall = { commandId: string; input: Record<string, unknown> }

function stubContext(claimStatus: string) {
  const calls: BusCall[] = []
  let status = claimStatus
  const commandBus = {
    execute: jest.fn(async (commandId: string, options: { input: Record<string, unknown> }) => {
      calls.push({ commandId, input: options.input })
      if (commandId === 'warranty_claims.claim.transition') status = String(options.input.toStatus)
      return { result: { claimId: CLAIM_ID } }
    }),
  }
  const em = {
    getConnection: () => ({ execute: jest.fn(async () => [{ status, customer_id: 'customer-1' }]) }),
  }
  const container = { resolve: (name: string) => (name === 'commandBus' ? commandBus : em) }
  const ctx = {
    container,
    auth: { sub: 'principal-1', tenantId: scope.tenantId, orgId: scope.organizationId },
    organizationScope: null,
    selectedOrganizationId: scope.organizationId,
    organizationIds: [scope.organizationId],
  } as unknown as CommandRuntimeContext
  return { ctx, em: em as never, calls }
}

const translate = (_key: string, fallback: string) => fallback

describe('selena claim handling flow (stubbed agents and command bus)', () => {
  it('approve → status transition → customer reply recorded with notification', async () => {
    const { ctx, em, calls } = stubContext('submitted')
    const applied = await applyDisposition(ctx, em, scope, CLAIM_ID, 'rejected_application_error', null, translate)
    expect(applied).toEqual({ claimId: CLAIM_ID, proposedStatus: 'rejected_application_error', status: 'rejected' })

    const communicatorOutput = claimCommunicatorResultSchema.parse({
      kind: 'proposal',
      proposal: {
        actions: [{ type: 'selena_demo.customer_reply.record', payload: { claimId: CLAIM_ID, reply } }],
        confidence: 0.9,
        rationale: 'Odpowiedź po portugalsku.',
      },
    })
    const normalizedPayload = {
      options: [{ id: 'option-1', label: 'Reply', actions: communicatorOutput.proposal.actions }],
    }
    const extracted = extractReplyFromProposalPayload(normalizedPayload, CLAIM_ID)
    expect(extracted).toEqual(reply)

    const notify = jest.fn(async () => undefined)
    const recorded = await recordCustomerReply(ctx, CLAIM_ID, extracted!, scope, notify)
    expect(recorded).toEqual({ claimId: CLAIM_ID, recorded: true, language: 'pt' })
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ claimId: CLAIM_ID, language: 'pt', scope }))

    expect(calls.map((call) => [call.commandId, call.input.toStatus ?? call.input.visibility ?? call.input.lineStatus])).toEqual([
      ['warranty_claims.claim.transition', 'in_review'],
      ['warranty_claims.claim_line.update', 'rejected'],
      ['warranty_claims.claim.transition', 'rejected'],
      ['warranty_claims.claim.comment', 'customer'],
      ['warranty_claims.claim.comment', 'internal'],
    ])
    expect(calls[1].input).toMatchObject({ claimId: CLAIM_ID, disposition: 'deny', qtyApproved: 0 })
    expect(calls[2].input).toMatchObject({ id: CLAIM_ID, rejectionReasonCode: 'application_error' })
    expect(String(calls[3].input.body)).toContain(reply.body)
    expect(String(calls[4].input.body)).toContain(reply.translationPl.body)
  })

  it('does not re-enter review when the claim is already in review', async () => {
    const { ctx, em, calls } = stubContext('in_review')
    await applyDisposition(ctx, em, scope, CLAIM_ID, 'accepted', null, translate)
    expect(calls.map((call) => call.input.toStatus)).toEqual(['approved'])
  })

  it('keeps a lab test claim in review with an internal comment', async () => {
    const { ctx, em, calls } = stubContext('in_review')
    const result = await applyDisposition(ctx, em, scope, CLAIM_ID, 'lab_test_required', null, translate)
    expect(result.status).toBe('in_review')
    expect(calls).toEqual([expect.objectContaining({ commandId: 'warranty_claims.claim.comment', input: expect.objectContaining({ visibility: 'internal' }) })])
  })

  it('maps every proposed status onto the warranty claim lifecycle', () => {
    expect(planDisposition('rejected_application_error')).toEqual({ kind: 'transition', toStatus: 'rejected', rejectionReasonCode: 'application_error' })
    expect(planDisposition('accepted')).toEqual({ kind: 'transition', toStatus: 'approved', rejectionReasonCode: null })
    expect(planDisposition('need_more_info')).toEqual({ kind: 'transition', toStatus: 'info_requested', rejectionReasonCode: null })
    expect(planDisposition('lab_test_required').kind).toBe('comment')
  })

  it('ignores replies for another claim', () => {
    const payload = { options: [{ id: 'o', label: 'l', actions: [{ type: 'selena_demo.customer_reply.record', payload: { claimId: '00000000-0000-4000-8000-000000000000', reply } }] }] }
    expect(extractReplyFromProposalPayload(payload, CLAIM_ID)).toBeNull()
  })

  it('requires a tenant and organization scope', () => {
    expect(() => resolveCommandScope({ auth: null, organizationScope: null, selectedOrganizationId: null } as unknown as CommandRuntimeContext)).toThrow()
  })
})

describe('selena read-only tools', () => {
  it('are all read-only and gated by selena_demo.view', () => {
    expect(aiTools.map((tool) => tool.name).sort()).toEqual(Object.values(SELENA_TOOL_IDS).sort())
    for (const tool of aiTools) {
      expect(tool.isMutation).toBe(false)
      expect(tool.requiredFeatures).toEqual(['selena_demo.view'])
    }
  })

  it('lists the four allowed statuses', async () => {
    const tool = aiTools.find((entry) => entry.name === SELENA_TOOL_IDS.listClaimStatuses)!
    const result = (await tool.handler({}, {} as never)) as { statuses: Array<{ status: string }> }
    expect(result.statuses.map((entry) => entry.status)).toEqual(['rejected_application_error', 'accepted', 'lab_test_required', 'need_more_info'])
  })

  it('returns labelled mock weather with a source', () => {
    const weather = getSelenaWeather('Bragança', '2026-12-02')
    expect(weather.mock).toBe(true)
    expect(weather.sources[0].type).toBe('weather_mock')
    expect(weather.sources[0].ref).toContain('mock')
  })

  it('refuses to query without a tenant scope', async () => {
    const tool = aiTools.find((entry) => entry.name === SELENA_TOOL_IDS.getClaim)!
    await expect(tool.handler({ claimId: CLAIM_ID }, { tenantId: null, organizationId: null } as never)).rejects.toThrow()
  })
})

describe('selena claim insight widget helpers', () => {
  it('reads the claim id only on the claim detail page', () => {
    expect(readClaimIdFromPath(`/backend/warranty_claims/${CLAIM_ID}`)).toBe(CLAIM_ID)
    expect(readClaimIdFromPath(`/backend/warranty_claims/${CLAIM_ID}/`)).toBe(CLAIM_ID)
    expect(readClaimIdFromPath('/backend/warranty_claims')).toBeNull()
    expect(readClaimIdFromPath(`/backend/warranty_claims/${CLAIM_ID}/edit`)).toBeNull()
    expect(readClaimIdFromPath(undefined)).toBeNull()
  })

  it('links only to in-app sources', () => {
    expect(isNavigableSourceRef('/backend/wms/lot/1')).toBe(true)
    expect(isNavigableSourceRef('/api/attachments/file/1')).toBe(true)
    expect(isNavigableSourceRef('weather (mock): Bragança 2026-12-02')).toBe(false)
    expect(isNavigableSourceRef('https://evil.example')).toBe(false)
  })

  it('marks reached milestones from process_instances.milestones_reached', () => {
    const view = buildMilestoneView(parseMilestonesReached(JSON.stringify([{ key: 'intake', at: '2026-12-10T10:00:00.000Z' }, { key: 'analysis', at: '2026-12-10T10:01:00.000Z' }])))
    expect(view.map((milestone) => [milestone.key, milestone.reached])).toEqual([
      ['intake', true],
      ['analysis', true],
      ['proposal', false],
      ['decision', false],
      ['communication', false],
      ['closure', false],
    ])
    expect(view[0].reachedAt).toBe('2026-12-10T10:00:00.000Z')
  })

  it('reads evidence, decision and gate from the workflow context', () => {
    const evidence = {
      language: 'pt', customerId: 'c', invoiceId: null, sku: 'FOAM-PRO65-S', lotNumber: 'L1', installationDate: '2026-12-02',
      installationCity: 'Bragança', ambientTempC: -6, productTempRange: { minC: 5, maxC: 35 }, symptoms: ['no_expansion'],
      otherClaimsSameLot: 0, claimValue: { amount: 235.2, currency: 'EUR' }, missingData: [], sources: [],
    }
    const insight = readWorkflowInsight({
      evidence,
      decision: { proposedStatus: 'rejected_application_error', confidence: 0.9, rationale: 'r', evidenceRefs: [], suggestedRemedy: 'none', remedyValue: null },
      gate: { result: { route: 'advisor', fired: [], autoExecute: false } },
      prep: { result: { gateFeedback: { ruleIds: ['R7'], attempt: 1 } } },
    })
    expect(insight.evidence?.sku).toBe('FOAM-PRO65-S')
    expect(insight.gate?.route).toBe('advisor')
    expect(insight.gateFeedback).toEqual({ ruleIds: ['R7'], attempt: 1 })
    expect(buildEvidenceRows(insight.evidence!).find((row) => row.key === 'ambient')?.value).toBe('-6 °C')
    expect(readWorkflowInsight(null)).toEqual({ evidence: null, decision: null, gate: null, gateFeedback: null })
  })
})
