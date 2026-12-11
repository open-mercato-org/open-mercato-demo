import { buildRemedyPlan, estimateGoodwillOrderValue, extractCommunicatorActions, remedyActionsToExecute, resolveTaskDueDate } from '../lib/remedies'
import { readIsoTimestampColumn } from '../lib/db'
import { evaluateRemedyGate } from '../lib/gate/rules'
import { computeDashboardKpis, decisionHours, type DashboardClaimFact } from '../lib/dashboard'
import { buildHistoricalTimeline } from '../lib/seedHistory'
import { NORDIS_HISTORICAL_CLAIMS } from '../seed/historicalClaims'
import { parseLotAlertDecisions, parseSettingAssignments } from '../lib/cliArgs'
import { formatFormData, readFiredRules, shortToolName, summarizeProposedOutput } from '../lib/claimAudit'
import { latestMilestone } from '../lib/claimFacts'
import type { NordisGoodwillRecord } from '../data/validators'

const CLAIM_ID = '11111111-1111-4111-8111-111111111111'

const reply = { type: 'nordis_demo.customer_reply.record', payload: { claimId: CLAIM_ID, reply: { language: 'pt', subject: 's', body: 'b', attachments: [], translationPl: { subject: 's', body: 'b' } } } }
const goodwill = { type: 'nordis_demo.goodwill.grant', payload: { claimId: CLAIM_ID, goodwill: { customerId: 'c', sku: 'FOAM-PRO65-W', discountPct: 8, validUntil: '2027-03-10' } } }
const replacement = { type: 'nordis_demo.replacement_order.create', payload: { claimId: CLAIM_ID, replacement: { customerId: 'c', lines: [{ sku: 'FOAM-STD-S', quantity: 480 }], note: 'n' } } }
const task = { type: 'nordis_demo.task.create', payload: { claimId: CLAIM_ID, task: { assigneeRole: 'quality_manager', title: 't', description: 'd', dueDate: '2026-12-20' } } }

describe('nordis remedy plan', () => {
  it('extracts the actions of the first proposal option for the claim', () => {
    const payload = { options: [{ id: 'o1', actions: [reply, goodwill, { type: 'unknown', payload: {} }] }] }
    expect(extractCommunicatorActions(payload, CLAIM_ID).map((action) => action.type)).toEqual([reply.type, goodwill.type])
    expect(extractCommunicatorActions(payload, '22222222-2222-4222-8222-222222222222')).toEqual([])
  })

  it('builds a plan and executes each remedy once, keeping every task', () => {
    const actions = extractCommunicatorActions({ actions: [reply, goodwill, goodwill, replacement, task, task] }, CLAIM_ID)
    const plan = buildRemedyPlan(actions)
    expect(plan.goodwill?.discountPct).toBe(8)
    expect(plan.replacement?.lines[0].quantity).toBe(480)
    expect(plan.tasks).toHaveLength(2)
    expect(remedyActionsToExecute(actions).map((action) => action.type)).toEqual([goodwill.type, replacement.type, task.type, task.type])
  })

  it('estimates the goodwill order value with the discount applied', () => {
    expect(estimateGoodwillOrderValue({ quantity: 48, unitPriceNet: 10.9, discountPct: 8 })).toBe(481.34)
    expect(estimateGoodwillOrderValue({ quantity: -1, unitPriceNet: 10, discountPct: 5 })).toBe(0)
  })
})

describe('nordis remedy gate (R5, R6)', () => {
  it('executes a goodwill offer of up to 10% without the quality manager', () => {
    expect(evaluateRemedyGate({ goodwillDiscountPct: 8, hasCreditNote: false, remedyAlreadyApprovedByQualityManager: false }).route).toBe('execute')
    expect(evaluateRemedyGate({ goodwillDiscountPct: 10, hasCreditNote: false, remedyAlreadyApprovedByQualityManager: false }).route).toBe('execute')
  })

  it('sends a goodwill offer above 10% to the quality manager (R6)', () => {
    const result = evaluateRemedyGate({ goodwillDiscountPct: 12, hasCreditNote: false, remedyAlreadyApprovedByQualityManager: true })
    expect(result.route).toBe('quality_manager')
    expect(result.fired.map((rule) => rule.ruleId)).toEqual(['R6'])
  })

  it('sends a credit note to a person unless the quality manager already approved the decision (R5)', () => {
    expect(evaluateRemedyGate({ goodwillDiscountPct: null, hasCreditNote: true, remedyAlreadyApprovedByQualityManager: false }).route).toBe('quality_manager')
    expect(evaluateRemedyGate({ goodwillDiscountPct: null, hasCreditNote: true, remedyAlreadyApprovedByQualityManager: true }).route).toBe('execute')
  })
})

function fact(overrides: Partial<DashboardClaimFact>): DashboardClaimFact {
  return { claimId: 'x', status: 'approved', rejectionReasonCode: null, submittedAt: '2026-12-01T00:00:00Z', firstDecisionAt: '2026-12-01T10:00:00Z', claimedAmount: 100, ...overrides }
}

function goodwillRecord(claimId: string, value: number): NordisGoodwillRecord {
  return { claimId, customerId: null, sku: 'FOAM-PRO65-W', discountPct: 8, validUntil: '2027-01-01', estimatedOrderValue: value, currency: 'EUR', grantedAt: '2026-12-01T00:00:00Z' }
}

describe('nordis dashboard KPIs', () => {
  it('computes the decision time in hours and ignores undecided or inconsistent claims', () => {
    expect(decisionHours(fact({}))).toBe(10)
    expect(decisionHours(fact({ firstDecisionAt: null }))).toBeNull()
    expect(decisionHours(fact({ firstDecisionAt: '2026-11-30T00:00:00Z' }))).toBeNull()
  })

  it('computes the KPIs from claims, goodwill offers and alerts', () => {
    const claims = [
      fact({ claimId: 'a' }),
      fact({ claimId: 'b', status: 'closed', rejectionReasonCode: 'application_error', firstDecisionAt: '2026-12-01T20:00:00Z', claimedAmount: 470.4 }),
      fact({ claimId: 'c', status: 'rejected', rejectionReasonCode: 'application_error', firstDecisionAt: '2026-12-02T06:00:00Z', claimedAmount: 230 }),
      fact({ claimId: 'd', status: 'in_review', firstDecisionAt: null }),
    ]
    const kpis = computeDashboardKpis({
      claims,
      goodwill: [goodwillRecord('b', 481.34), goodwillRecord('c', 200), goodwillRecord('other-tenant-claim', 999)],
      activeLotAlerts: 1,
    })
    expect(kpis).toMatchObject({
      demoData: true,
      claimCount: 4,
      decidedCount: 3,
      avgHoursToDecision: 20,
      applicationErrorShare: 0.667,
      creditNotesAvoidedValue: 700.4,
      activeLotAlerts: 1,
      goodwillOffers: 2,
      goodwillSalesValue: 681.34,
      currency: 'EUR',
    })
    expect(kpis.byStatus.map((entry) => entry.status).slice(0, 7)).toEqual(['submitted', 'in_review', 'info_requested', 'approved', 'rejected', 'resolved', 'closed'])
    expect(kpis.byStatus.find((entry) => entry.status === 'approved')).toEqual({ status: 'approved', count: 1 })
  })

  it('returns nulls instead of dividing by zero', () => {
    const kpis = computeDashboardKpis({ claims: [], goodwill: [], activeLotAlerts: 0 })
    expect(kpis).toMatchObject({ claimCount: 0, avgHoursToDecision: null, applicationErrorShare: null, creditNotesAvoidedValue: 0, goodwillSalesValue: 0 })
  })
})

describe('nordis historical claims seed', () => {
  it('seeds about 15 claims from the last 90 days and never on the demo lots', () => {
    expect(NORDIS_HISTORICAL_CLAIMS.length).toBe(15)
    const demoLots = new Set(['L2611-0457', 'L2611-0312', 'L2610-0733'])
    for (const seed of NORDIS_HISTORICAL_CLAIMS) {
      expect(seed.daysAgo).toBeLessThanOrEqual(90)
      if (seed.lotNumber) expect(demoLots.has(seed.lotNumber)).toBe(false)
    }
    const lots = NORDIS_HISTORICAL_CLAIMS.map((seed) => seed.lotNumber).filter(Boolean)
    expect(new Set(lots).size).toBe(lots.length)
  })

  it('places the decision after submission and closure after the decision', () => {
    const now = new Date('2026-12-10T12:00:00Z')
    const timeline = buildHistoricalTimeline({ daysAgo: 10, decisionHours: 30 }, now)
    expect(timeline.decidedAt.getTime() - timeline.createdAt.getTime()).toBe(30 * 3600 * 1000)
    expect(timeline.closedAt.getTime()).toBeGreaterThan(timeline.decidedAt.getTime())
    expect(timeline.closedAt.getTime()).toBeLessThan(now.getTime())
  })
})

describe('nordis CLI arguments', () => {
  it('parses settings assignments and rejects unknown keys', () => {
    expect(parseSettingAssignments(['autoExecute=true', 'clusterMinClaims=4'])).toEqual({ autoExecute: true, clusterMinClaims: 4 })
    expect(parseSettingAssignments(['nope=1'])).toBeNull()
    expect(parseSettingAssignments(['clusterMinClaims=abc'])).toBeNull()
  })

  it('approves every lot alert proposal unless a reject flag is given', () => {
    expect(parseLotAlertDecisions([])).toEqual({ lotBlock: 'approve', qualitySummary: 'approve', labTask: 'approve' })
    expect(parseLotAlertDecisions(['--reject-labTask'])).toEqual({ lotBlock: 'approve', qualitySummary: 'approve', labTask: 'reject' })
    expect(parseLotAlertDecisions(['--reject'])).toEqual({ lotBlock: 'reject', qualitySummary: 'reject', labTask: 'reject' })
  })
})

describe('nordis business trace and audit helpers', () => {
  it('summarises agent runs in business terms', () => {
    expect(shortToolName('nordis_demo.get_lot')).toBe('get_lot')
    expect(summarizeProposedOutput({ kind: 'research', data: { proposedStatus: 'accepted', suggestedRemedy: 'replacement' } })).toBe('suggestedRemedy: replacement')
    expect(summarizeProposedOutput('not json')).toBeNull()
    expect(formatFormData({ approval: 'approve', nested: { a: 1 } })).toBe('approval=approve')
    expect(readFiredRules({ fired: [{ ruleId: 'R2', fired: true, reasonCode: 'r2_value' }, { ruleId: 'R3', fired: false }] })).toEqual(['R2 (r2_value)'])
  })

  it('picks the furthest milestone reached for the claim list', () => {
    expect(latestMilestone([{ key: 'intake' }, { key: 'decision' }, { key: 'analysis' }])).toBe('decision')
    expect(latestMilestone([])).toBeNull()
  })

  it('falls back to a date three days ahead when an agent proposes an unusable due date', () => {
    const now = new Date('2026-12-10T12:00:00Z')
    expect(resolveTaskDueDate('2026-12-20', now)).toBe('2026-12-20')
    expect(resolveTaskDueDate('未提供', now)).toBe('2026-12-13')
    expect(resolveTaskDueDate('', now)).toBe('2026-12-13')
    expect(resolveTaskDueDate(undefined, now)).toBe('2026-12-13')
  })

  it('normalizes database timestamps to ISO for optimistic lock tokens', () => {
    expect(readIsoTimestampColumn({ updated_at: '2026-12-10 00:41:50.251+00' }, 'updated_at')).toBe('2026-12-10T00:41:50.251Z')
    expect(readIsoTimestampColumn({ updated_at: new Date('2026-12-10T00:41:50.251Z') }, 'updated_at')).toBe('2026-12-10T00:41:50.251Z')
    expect(readIsoTimestampColumn({ updated_at: null }, 'updated_at')).toBeNull()
  })
})
