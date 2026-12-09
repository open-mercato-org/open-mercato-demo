import type { TranslateFn } from '@open-mercato/shared/lib/i18n/context'
import { describeMatchLeaf } from '../lib/matchReason'

const t: TranslateFn = (_key, fallback, params) => {
  let text = fallback ?? _key
  for (const [name, value] of Object.entries(params ?? {})) text = text.replace(`{${name}}`, String(value))
  return text
}

describe('describeMatchLeaf', () => {
  it('phrases list rules as plain English with the found value', () => {
    expect(
      describeMatchLeaf(t, { field: 'company.industry', operator: 'IN', expected: ['logistics', 'freight forwarding'], actual: 'logistics', passed: true }),
    ).toEqual({ text: 'Industry is logistics or freight forwarding', detail: 'found: logistics' })
  })

  it('phrases numeric rules with their unit', () => {
    expect(describeMatchLeaf(t, { field: 'company.headcount', operator: '>', expected: 2000, actual: 500, passed: false })).toEqual({
      text: 'More than 2000 employees',
      detail: 'found: 500',
    })
  })

  it('phrases customer flags and trigger recency', () => {
    expect(describeMatchLeaf(t, { field: 'company.isCustomer', operator: '=', expected: true, actual: false, passed: false }).text).toBe(
      'Already a customer',
    )
    expect(describeMatchLeaf(t, { field: 'triggers.new_coo.ageDays', operator: '<=', expected: 90, actual: 12, passed: true })).toEqual({
      text: 'New coo in the last 90 days',
      detail: '12 days ago',
    })
  })

  it('falls back to the raw rule for unknown fields', () => {
    expect(describeMatchLeaf(t, { field: 'custom.score', operator: '>', expected: 3, actual: null, passed: false })).toEqual({
      text: 'custom.score > 3',
      detail: '(—)',
    })
  })

  it('reports a missing value as not found yet', () => {
    expect(describeMatchLeaf(t, { field: 'person.seat', operator: 'IN', expected: ['COO'], actual: null, passed: false }).detail).toBe('not found yet')
  })
})
