import {
  addDaysToDateOnly,
  computeMilestoneProgress,
  planMilestones,
  resolveTemplateItems,
  shouldSuggestProjectDone,
  toDateOnly,
} from '../lib/milestones'
import { DEFAULT_TEMPLATE_ITEMS } from '../data/constants'

describe('milestone due dates', () => {
  it('adds day offsets across month, year and leap-day boundaries', () => {
    expect(addDaysToDateOnly('2026-12-01', 7)).toBe('2026-12-08')
    expect(addDaysToDateOnly('2026-12-25', 10)).toBe('2027-01-04')
    expect(addDaysToDateOnly('2028-02-28', 1)).toBe('2028-02-29')
    expect(addDaysToDateOnly('2027-02-28', 1)).toBe('2027-03-01')
    expect(addDaysToDateOnly('2026-03-28', 3)).toBe('2026-03-31')
    expect(addDaysToDateOnly('2026-12-01', 0)).toBe('2026-12-01')
  })

  it('rejects values that are not date-only strings', () => {
    expect(() => addDaysToDateOnly('2026-12-01T10:00:00Z', 1)).toThrow('[internal]')
  })

  it('plans the default "Pilot project" milestones as start + offset in sequence order', () => {
    const planned = planMilestones('2026-12-01', resolveTemplateItems(null))
    expect(planned).toEqual([
      { title: 'Kick-off', sequence: 1, dueDate: '2026-12-08' },
      { title: 'Discovery workshop', sequence: 2, dueDate: '2026-12-22' },
      { title: 'Pilot live', sequence: 3, dueDate: '2027-01-30' },
      { title: 'Review & scale decision', sequence: 4, dueDate: '2027-03-01' },
    ])
  })

  it('sorts template items by sequence before planning', () => {
    const planned = planMilestones('2026-01-01', [
      { title: 'B', offsetDays: 10, sequence: 2 },
      { title: 'A', offsetDays: 5, sequence: 1 },
    ])
    expect(planned.map((item) => item.title)).toEqual(['A', 'B'])
    expect(planned[1].dueDate).toBe('2026-01-11')
  })

  it('falls back to the built-in template when the stored template has no items', () => {
    expect(resolveTemplateItems([])).toEqual(DEFAULT_TEMPLATE_ITEMS.map((item) => ({ ...item })))
    expect(resolveTemplateItems([{ title: 'Only', offsetDays: 1, sequence: 1 }])).toHaveLength(1)
  })

  it('normalizes dates to date-only strings', () => {
    expect(toDateOnly('2026-11-30')).toBe('2026-11-30')
    expect(toDateOnly(null)).toBeNull()
    expect(toDateOnly('')).toBeNull()
    expect(toDateOnly('not a date')).toBeNull()
    expect(toDateOnly(new Date(2026, 10, 30, 23, 30))).toBe('2026-11-30')
  })
})

describe('milestone progress', () => {
  it('counts done, skipped and open milestones', () => {
    expect(computeMilestoneProgress(['done', 'open', 'skipped', 'open'])).toEqual({
      total: 4,
      done: 1,
      skipped: 1,
      open: 2,
      allClosed: false,
    })
    expect(computeMilestoneProgress([]).allClosed).toBe(false)
  })

  it('suggests done only when every milestone is closed and the project is still running', () => {
    const closed = computeMilestoneProgress(['done', 'skipped'])
    expect(shouldSuggestProjectDone('active', closed)).toBe(true)
    expect(shouldSuggestProjectDone('done', closed)).toBe(false)
    expect(shouldSuggestProjectDone('cancelled', closed)).toBe(false)
    expect(shouldSuggestProjectDone('active', computeMilestoneProgress(['done', 'open']))).toBe(false)
  })
})
