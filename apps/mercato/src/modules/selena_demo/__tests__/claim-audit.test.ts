import { buildGateEntry, readFiredRuleIds, readFormFields, readProposedOutput } from '../lib/claimAudit'
import {
  agentRole,
  formFieldValueLabel,
  gateSentence,
  hasTimestamp,
  ruleChip,
  stripRulePrefix,
  summarizeAudit,
} from '../components/audit/auditPresentation'
import type { SelenaAuditEntry, SelenaTraceSummary } from '../data/validators'

const AT = '2026-12-10T10:00:00.000Z'

function entry(overrides: Partial<SelenaAuditEntry>): SelenaAuditEntry {
  return { at: AT, kind: 'command', title: 't', detail: null, actor: null, href: null, ...overrides }
}

function run(overrides: Partial<SelenaTraceSummary['runs'][number]>): SelenaTraceSummary['runs'][number] {
  return { runId: 'r', agentId: 'selena_demo.claim_researcher', status: 'completed', startedAt: AT, latencyMs: 1000, tokens: 10, checked: [], proposed: null, href: '/x', ...overrides }
}

describe('claim audit structured fields', () => {
  it('reads fired rule ids and the proposed output as structured values', () => {
    expect(readFiredRuleIds({ fired: [{ ruleId: 'R8', reasonCode: 'r8_auto' }, { ruleId: 'R2', fired: false }, 'R4'] })).toEqual(['R8', 'R4'])
    expect(readProposedOutput({ data: { outcome: ' accepted ' } })).toEqual({ key: 'outcome', value: 'accepted' })
    expect(readProposedOutput(null)).toBeNull()
  })

  it('keeps only primitive, non-empty form fields', () => {
    expect(readFormFields({ approval: 'approve', note: '  ', urgent: true, nested: { a: 1 } })).toEqual({ approval: 'approve', urgent: true })
    expect(readFormFields('{}')).toBeNull()
  })

  it('builds a gate entry with route, scope and rule ids next to the legacy title', () => {
    const gate = buildGateEntry({ route: 'advisor', fired: [{ ruleId: 'R4', reasonCode: 'r4_low_confidence' }] }, AT, 'claim')
    expect(gate).toMatchObject({ title: 'gate → advisor', detail: 'R4 (r4_low_confidence)', route: 'advisor', gateScope: 'claim', ruleIds: ['R4'] })
    expect(buildGateEntry({ route: 'execute' }, AT, 'remedy')?.title).toBe('remedy gate → execute')
    expect(buildGateEntry({ route: 'auto' }, null, 'claim')).toBeNull()
  })
})

describe('claim audit presentation', () => {
  it('turns gate routes and rules into readable labels', () => {
    expect(gateSentence('claim', 'advisor')).toEqual({ key: 'selena_demo.claimAudit.gateSentence.claim.advisor', fallback: 'Rule gate sent the claim to the technical advisor' })
    expect(gateSentence(null, 'weird').fallback).toBe('Rule gate checked the decision')
    expect(stripRulePrefix('R8: auto-execution allowed')).toBe('Auto-execution allowed')
    expect(stripRulePrefix('R8')).toBe('R8')
    expect(ruleChip('R8')).toMatchObject({ code: 'R8', key: 'selena_demo.gate.rules.R8' })
  })

  it('maps agents to roles and form values to labels', () => {
    expect(agentRole('selena_demo.claim_researcher')).toBe('researcher')
    expect(agentRole('selena_demo.claim_decider')).toBe('decider')
    expect(agentRole('selena_demo.claim_communicator')).toBe('communicator')
    expect(agentRole('selena_demo.lot_quality_researcher')).toBe('lot')
    expect(formFieldValueLabel('approve')).toEqual({ key: 'selena_demo.claimAudit.formValues.approve', fallback: 'Approve' })
    expect(formFieldValueLabel('Looks fine to me')).toEqual({ key: null, fallback: 'Looks fine to me' })
    expect(formFieldValueLabel(false).fallback).toBe('No')
    expect(hasTimestamp(new Date(0).toISOString())).toBe(false)
    expect(hasTimestamp(AT)).toBe(true)
  })

  it('summarizes runs, tool calls, the last claim gate and human decisions', () => {
    const summary = summarizeAudit(
      [
        entry({ kind: 'gate', gateScope: 'claim', route: 'advisor', ruleIds: ['R4', 'R2'] }),
        entry({ kind: 'gate', gateScope: 'remedy', route: 'execute', ruleIds: [] }),
        entry({ kind: 'human_decision', taskStatus: 'completed' }),
        entry({ kind: 'human_decision', taskStatus: 'PENDING' }),
      ],
      [run({ toolCallCount: 5, checked: ['a', 'b'] }), run({ status: 'failed', checked: ['a'] })],
    )
    expect(summary).toEqual({ agentRuns: 2, completedRuns: 1, toolCalls: 6, gateRoute: 'advisor', firedRules: 2, humanDecided: 1, humanWaiting: 1 })
  })
})
