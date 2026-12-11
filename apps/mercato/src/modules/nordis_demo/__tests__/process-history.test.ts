import { buildSimulatedClaimCases, NORDIS_KPI_HISTORY_TRIGGER } from '../lib/processHistory'

const now = new Date('2026-12-11T12:00:00.000Z')

describe('Nordis process KPI history', () => {
  const cases = buildSimulatedClaimCases({ orgKey: 'pl', count: 64, now, claimPrefix: 'WTY-PL' })

  it('is deterministic and idempotent by key', () => {
    const again = buildSimulatedClaimCases({ orgKey: 'pl', count: 64, now, claimPrefix: 'WTY-PL' })
    expect(again.map((entry) => entry.processInstanceId)).toEqual(cases.map((entry) => entry.processInstanceId))
    expect(new Set(cases.map((entry) => entry.idempotencyKey)).size).toBe(64)
    expect(cases.every((entry) => entry.idempotencyKey.startsWith(`${NORDIS_KPI_HISTORY_TRIGGER}:pl:`))).toBe(true)
  })

  it('keeps every case inside the last 90 days with an ordered timeline', () => {
    for (const entry of cases) {
      expect(entry.openedAt.getTime()).toBeLessThan(now.getTime())
      expect(now.getTime() - entry.openedAt.getTime()).toBeLessThan(90 * 24 * 60 * 60 * 1000)
      const times = entry.milestones.map((milestone) => milestone.at.getTime())
      expect([...times].sort((left, right) => left - right)).toEqual(times)
      if (entry.completedAt) expect(entry.completedAt.getTime()).toBeGreaterThanOrEqual(times[times.length - 1])
    }
  })

  it('makes cold installations the case segment people correct most', () => {
    const decided = cases.filter((entry) => entry.proposal && entry.proposal.disposition !== 'pending')
    const correctedShare = (subset: typeof decided) =>
      subset.filter((entry) => entry.proposal?.correction).length / Math.max(1, subset.length)
    const cold = decided.filter((entry) => entry.facets.installTemperature === 'below 5 °C')
    const rest = decided.filter((entry) => entry.facets.installTemperature !== 'below 5 °C')
    expect(cold.length).toBeGreaterThanOrEqual(3)
    expect(correctedShare(cold)).toBeGreaterThan(correctedShare(rest))
  })

  it('charges more for cases where the gate sent the decider back', () => {
    const cost = (entry: (typeof cases)[number]) => entry.runs.reduce((sum, run) => sum + run.costMicros, 0)
    const retried = cases.filter((entry) => entry.runs.filter((run) => run.stepId === 'decide').length > 1)
    const single = cases.filter((entry) => entry.runs.filter((run) => run.stepId === 'decide').length === 1)
    expect(retried.length).toBeGreaterThan(0)
    const average = (list: typeof cases) => list.reduce((sum, entry) => sum + cost(entry), 0) / list.length
    expect(average(retried)).toBeGreaterThan(average(single))
  })
})
