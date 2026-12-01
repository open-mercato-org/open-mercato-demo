import { evaluateExpression, type ConditionExpression } from '@open-mercato/core/modules/business_rules/lib/expression-evaluator'
import type { ConditionNode, MatchContext } from '../data/validators'
import { collectLeafTraces, recombineFromLeaves, traceCondition } from '../lib/conditionTrace'
import { buildEvaluationData, matchHook, orderCandidates, type MatcherHook } from '../lib/hookMatcher'
import { DEMO_HOOKS } from '../lib/seeds'

const STRATEGY_ID = '11111111-1111-4111-8111-111111111111'
const OTHER_STRATEGY_ID = '22222222-2222-4222-8222-222222222222'
const NOW = new Date('2026-11-30T12:00:00Z')

function baseContext(overrides: Partial<MatchContext> = {}): MatchContext {
  return {
    company: { industry: 'freight forwarding', headcount: 640, country: 'DE', isCustomer: false },
    facts: {
      'trigger:new_coo': { value: 'Jana Weber joined as COO', observedAt: '2026-10-01', ageDays: 60 },
      customs_brokerage: { value: 'Runs an in-house customs desk', observedAt: '2026-09-10', ageDays: 81 },
    },
    triggers: [{ key: 'trigger:new_coo', ageDays: 60 }],
    person: { seat: 'COO', seniority: 'c_level', warmthLevel: 'acquaintance' },
    channel: 'linkedin_dm',
    ...overrides,
  }
}

let hookCounter = 0

function hook(overrides: Partial<MatcherHook> = {}): MatcherHook {
  hookCounter += 1
  return {
    id: `00000000-0000-4000-8000-${String(hookCounter).padStart(12, '0')}`,
    title: `Hook ${hookCounter}`,
    strategyId: STRATEGY_ID,
    status: 'live',
    channels: ['linkedin_dm', 'email'],
    priority: 0,
    updatedAt: '2026-11-01T00:00:00Z',
    useWhen: { operator: 'AND', rules: [{ field: 'company.headcount', operator: '>=', value: 200 }] },
    dontUseWhen: null,
    ...overrides,
  }
}

describe('hook matcher', () => {
  it('returns the highest-priority live hook whose rules pass, with a reason trace', () => {
    const low = hook({ title: 'Low', priority: 1 })
    const high = hook({ title: 'High', priority: 10 })
    const result = matchHook([low, high], baseContext(), { strategyId: STRATEGY_ID, now: NOW })
    expect(result.hook).toEqual({ id: high.id, title: 'High' })
    expect(result.reason.useWhen).toEqual([
      { field: 'company.headcount', operator: '>=', expected: 200, actual: 640, passed: true },
    ])
    expect(result.rejected).toEqual([])
    expect(result.closestRejection).toBeNull()
  })

  it('orders equal priorities by most recent update, then id', () => {
    const older = hook({ title: 'Older', priority: 5, updatedAt: '2026-10-01T00:00:00Z' })
    const newer = hook({ title: 'Newer', priority: 5, updatedAt: '2026-11-15T00:00:00Z' })
    const ordered = orderCandidates([older, newer], STRATEGY_ID)
    expect(ordered.map((entry) => entry.title)).toEqual(['Newer', 'Older'])
  })

  it('never considers draft or retired hooks, or hooks of another strategy', () => {
    const draft = hook({ status: 'draft', priority: 100 })
    const retired = hook({ status: 'retired', priority: 90 })
    const foreign = hook({ strategyId: OTHER_STRATEGY_ID, priority: 80 })
    const global = hook({ strategyId: null, title: 'Global', priority: 1 })
    const result = matchHook([draft, retired, foreign, global], baseContext(), { strategyId: STRATEGY_ID, now: NOW })
    expect(result.hook?.id).toBe(global.id)
    expect(result.rejected).toEqual([])
  })

  it('rejects hooks whose channels do not include the requested channel', () => {
    const emailOnly = hook({ channels: ['email'], priority: 10, title: 'Email only' })
    const dm = hook({ channels: ['linkedin_dm'], priority: 1, title: 'DM' })
    const result = matchHook([emailOnly, dm], baseContext(), { strategyId: STRATEGY_ID, now: NOW })
    expect(result.hook?.id).toBe(dm.id)
    expect(result.rejected).toEqual([{ hookId: emailOnly.id, title: 'Email only', failedOn: 'channel', trace: [] }])
  })

  it('rejects a hook when dont_use_when matches and falls through to the next one', () => {
    const blocked = hook({
      title: 'Blocked',
      priority: 10,
      dontUseWhen: { operator: 'OR', rules: [{ field: 'person.seat', operator: '=', value: 'COO' }] },
    })
    const fallback = hook({ title: 'Fallback', priority: 1 })
    const result = matchHook([blocked, fallback], baseContext(), { strategyId: STRATEGY_ID, now: NOW })
    expect(result.hook?.id).toBe(fallback.id)
    expect(result.rejected).toHaveLength(1)
    expect(result.rejected[0]).toMatchObject({ hookId: blocked.id, failedOn: 'dont_use_when' })
    expect(result.rejected[0].trace).toEqual([
      { field: 'person.seat', operator: '=', expected: 'COO', actual: 'COO', passed: true },
    ])
  })

  it('returns null with the closest rejection when nothing fits', () => {
    const farOff = hook({
      title: 'Far off',
      priority: 10,
      useWhen: {
        operator: 'AND',
        rules: [
          { field: 'company.country', operator: '=', value: 'FR' },
          { field: 'company.headcount', operator: '>', value: 5000 },
        ],
      },
    })
    const close = hook({
      title: 'Close',
      priority: 5,
      useWhen: {
        operator: 'AND',
        rules: [
          { field: 'company.country', operator: '=', value: 'DE' },
          { field: 'company.headcount', operator: '>', value: 5000 },
        ],
      },
    })
    const result = matchHook([farOff, close], baseContext(), { strategyId: STRATEGY_ID, now: NOW })
    expect(result.hook).toBeNull()
    expect(result.rejected.map((entry) => entry.failedOn)).toEqual(['use_when', 'use_when'])
    expect(result.closestRejection?.hookId).toBe(close.id)
    expect(result.closestRejection?.trace.map((leaf) => leaf.passed)).toEqual([true, false])
  })

  it('prefers a dont_use_when rejection as the closest one', () => {
    const useWhenMiss = hook({ useWhen: { field: 'company.country', operator: '=', value: 'FR' }, priority: 9 })
    const vetoed = hook({ dontUseWhen: { field: 'company.isCustomer', operator: '=', value: false }, priority: 1 })
    const result = matchHook([useWhenMiss, vetoed], baseContext(), { strategyId: STRATEGY_ID, now: NOW })
    expect(result.hook).toBeNull()
    expect(result.closestRejection?.hookId).toBe(vetoed.id)
  })

  it('treats an empty use_when as no match and an empty dont_use_when as no veto', () => {
    const empty = hook({ useWhen: { operator: 'AND', rules: [] }, priority: 5 })
    const ok = hook({ dontUseWhen: { operator: 'OR', rules: [] }, priority: 1 })
    const result = matchHook([empty, ok], baseContext(), { strategyId: STRATEGY_ID, now: NOW })
    expect(result.hook?.id).toBe(ok.id)
    expect(result.rejected[0]).toMatchObject({ hookId: empty.id, failedOn: 'use_when', trace: [] })
  })

  it('returns hook null and no rejections when there are no candidates', () => {
    const result = matchHook([], baseContext(), { strategyId: STRATEGY_ID, now: NOW })
    expect(result).toEqual({ hook: null, reason: { useWhen: [], dontUseWhen: [] }, rejected: [], closestRejection: null })
  })

  it('normalizes fact and trigger keys into rule-addressable paths', () => {
    const data = buildEvaluationData(baseContext())
    expect(data.factKeys).toEqual(['customs_brokerage', 'trigger_new_coo'])
    expect(data.triggerKeys).toEqual(['trigger_new_coo'])
    expect(data.triggers.trigger_new_coo.ageDays).toBe(60)
  })

  it('matches the seeded demo hooks for a forwarder COO with a recent new-COO trigger', () => {
    const seeded: MatcherHook[] = DEMO_HOOKS.map((seed, index) => ({
      id: `00000000-0000-4000-9000-00000000000${index}`,
      title: seed.title,
      strategyId: seed.strategyScoped ? STRATEGY_ID : null,
      status: seed.status,
      channels: seed.channels,
      priority: seed.priority,
      updatedAt: '2026-11-01T00:00:00Z',
      useWhen: seed.useWhen,
      dontUseWhen: seed.dontUseWhen,
    }))
    const dm = matchHook(seeded, baseContext(), { strategyId: STRATEGY_ID, now: NOW })
    expect(dm.hook?.title).toBe('Dispatch automation')
    const connectionNote = matchHook(seeded, baseContext({ channel: 'linkedin_connection_note' }), {
      strategyId: STRATEGY_ID,
      now: NOW,
    })
    expect(connectionNote.hook?.title).toBe('Carrier onboarding portal')
    const staleTrigger = matchHook(
      seeded,
      baseContext({ triggers: [{ key: 'trigger:new_coo', ageDays: 200 }] }),
      { strategyId: STRATEGY_ID, now: NOW },
    )
    expect(staleTrigger.hook?.title).toBe('Carrier onboarding portal')
    const customer = matchHook(
      seeded,
      baseContext({ company: { industry: 'logistics', headcount: 640, country: 'FR', isCustomer: true } }),
      { strategyId: STRATEGY_ID, now: NOW },
    )
    expect(customer.hook).toBeNull()
    expect(customer.closestRejection?.failedOn).toBe('dont_use_when')
  })
})

describe('leaf trace agrees with the whole-tree evaluation', () => {
  const contexts: MatchContext[] = [
    baseContext(),
    baseContext({ company: { industry: 'retail', headcount: 50, country: 'FR', isCustomer: true } }),
    baseContext({ person: { seat: null, seniority: null, warmthLevel: null }, triggers: [], facts: {} }),
    baseContext({ company: { industry: '3pl', headcount: 2500, country: 'PL', isCustomer: false } }),
  ]

  const expressions: ConditionNode[] = [
    { field: 'company.headcount', operator: '>=', value: 200 },
    { operator: 'AND', rules: [{ field: 'company.country', operator: 'IN', value: ['DE', 'PL'] }, { field: 'company.isCustomer', operator: '=', value: false }] },
    { operator: 'OR', rules: [{ field: 'person.seat', operator: '=', value: 'CTO' }, { field: 'company.industry', operator: 'STARTS_WITH', value: 'freight' }] },
    { operator: 'NOT', rules: [{ field: 'company.industry', operator: '=', value: 'retail' }] },
    { operator: 'NOT', rules: [{ field: 'company.headcount', operator: '>', value: 100 }, { field: 'company.isCustomer', operator: '=', value: true }] },
    {
      operator: 'AND',
      rules: [
        { operator: 'OR', rules: [{ field: 'triggerKeys', operator: 'CONTAINS', value: 'trigger_new_coo' }, { field: 'factKeys', operator: 'CONTAINS', value: 'customs_brokerage' }] },
        { operator: 'NOT', rules: [{ field: 'person.warmthLevel', operator: '=', value: 'cold' }] },
        { field: 'person.seniority', operator: 'IS_NOT_EMPTY', value: null },
      ],
    },
    { operator: 'AND', rules: [] },
    ...DEMO_HOOKS.flatMap((seed) => [seed.useWhen, seed.dontUseWhen]),
  ]

  type Fixture = { context: MatchContext; expression: ConditionNode; label: string }
  const fixtures: Fixture[] = contexts.flatMap((context, contextIndex) =>
    expressions.map((expression, expressionIndex) => ({ context, expression, label: `${contextIndex}:${expressionIndex}` })),
  )

  it.each(fixtures)(
    'fixture $label',
    ({ context, expression }: Fixture) => {
      const data: Record<string, unknown> = buildEvaluationData(context)
      const evaluationContext = { now: NOW, today: NOW }
      const whole = evaluateExpression(expression as unknown as ConditionExpression, data, evaluationContext)
      const leaves = collectLeafTraces(expression, data, evaluationContext)
      expect(recombineFromLeaves(expression, leaves)).toBe(whole)
      const traced = traceCondition(expression, data, evaluationContext)
      if (leaves.length > 0) expect(traced.result).toBe(whole)
    },
  )
})
