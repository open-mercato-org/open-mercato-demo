import {
  appendAt,
  buildAttributeLeaf,
  buildTriggerGroup,
  defaultLeafFor,
  ensureRootGroup,
  readAttributeRule,
  readTriggerRule,
  removeAt,
  replaceAt,
} from '../lib/ruleTree'
import type { ConditionNode } from '../data/validators'

const seeded: ConditionNode = {
  operator: 'AND',
  rules: [
    { field: 'company.industry', operator: 'IN', value: ['logistics', '3pl'] },
    { field: 'company.headcount', operator: '>=', value: 200 },
    {
      operator: 'OR',
      rules: [
        { operator: 'AND', rules: [{ field: 'triggerKeys', operator: 'CONTAINS', value: 'trigger_new_coo' }, { field: 'triggers.trigger_new_coo.ageDays', operator: '<=', value: 120 }] },
      ],
    },
  ],
}

describe('hook rule tree', () => {
  it('reads attribute leaves and normalizes single-value equality on list fields', () => {
    expect(readAttributeRule({ field: 'company.industry', operator: '=', value: '3pl' })).toMatchObject({ operator: 'IN', values: ['3pl'] })
    expect(readAttributeRule({ field: 'company.headcount', operator: '>=', value: 200 })).toMatchObject({ number: 200 })
    expect(readAttributeRule({ field: 'company.isCustomer', operator: '=', value: true })).toMatchObject({ flag: true })
    expect(readAttributeRule({ field: 'unknown.field', operator: '=', value: 1 })).toBeNull()
    expect(readAttributeRule({ field: 'company.headcount', operator: 'MATCHES', value: 1 })).toBeNull()
  })

  it('round-trips attribute rules to leaves', () => {
    const rule = readAttributeRule({ field: 'company.country', operator: 'NOT_IN', value: ['DE'] })!
    expect(buildAttributeLeaf({ ...rule, values: ['DE', 'PL'] })).toEqual({ field: 'company.country', operator: 'NOT_IN', value: ['DE', 'PL'] })
    expect(defaultLeafFor('company.isCustomer')).toEqual({ field: 'company.isCustomer', operator: '=', value: true })
  })

  it('recognizes the recent-trigger pair and rebuilds it with a normalized key', () => {
    const group = (seeded as { rules: ConditionNode[] }).rules[2] as { rules: ConditionNode[] }
    expect(readTriggerRule(group.rules[0])).toEqual({ key: 'trigger_new_coo', maxAgeDays: 120 })
    expect(readTriggerRule(buildTriggerGroup({ key: 'trigger:fleet_expansion', maxAgeDays: 90 }))).toEqual({ key: 'trigger_fleet_expansion', maxAgeDays: 90 })
    expect(readTriggerRule({ operator: 'AND', rules: [{ field: 'triggerKeys', operator: 'CONTAINS', value: 'a' }, { field: 'triggers.b.ageDays', operator: '<=', value: 1 }] })).toBeNull()
  })

  it('edits the tree by path without touching siblings', () => {
    const replaced = replaceAt(seeded, [1], { field: 'company.headcount', operator: '>=', value: 500 }) as { rules: ConditionNode[] }
    expect(replaced.rules[1]).toEqual({ field: 'company.headcount', operator: '>=', value: 500 })
    expect(replaced.rules[0]).toBe((seeded as { rules: ConditionNode[] }).rules[0])
    const removed = removeAt(seeded, [2, 0]) as { rules: Array<{ rules?: ConditionNode[] }> }
    expect(removed.rules[2].rules).toEqual([])
    const appended = appendAt(seeded, [2], defaultLeafFor('person.seat')) as { rules: Array<{ rules?: ConditionNode[] }> }
    expect(appended.rules[2].rules).toHaveLength(2)
    expect(removeAt(seeded, [])).toBeNull()
  })

  it('wraps a lone leaf or trigger in a root AND group', () => {
    expect(ensureRootGroup(null)).toEqual({ operator: 'AND', rules: [] })
    const leaf = { field: 'company.isCustomer', operator: '=', value: true }
    expect(ensureRootGroup(leaf)).toEqual({ operator: 'AND', rules: [leaf] })
    const trigger = buildTriggerGroup({ key: 'trigger_new_coo', maxAgeDays: 120 })
    expect(ensureRootGroup(trigger)).toEqual({ operator: 'AND', rules: [trigger] })
    expect(ensureRootGroup(seeded)).toBe(seeded)
  })
})
