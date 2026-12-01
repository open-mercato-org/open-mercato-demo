import {
  DEFAULT_VERSION_CONTENT,
  publishableVersionContentSchema,
  strategyCreateSchema,
  strategyVersionContentSchema,
  strategyVersionUpdateSchema,
  type StrategyVersionContent,
} from '../data/validators'
import { computeContentHash, isSameContent } from '../lib/canonicalHash'
import { DEMO_STRATEGY_CONTENT } from '../lib/seeds'
import { diffVersionContent, normalizeVersionContent } from '../lib/versionContent'

function content(overrides: Partial<StrategyVersionContent> = {}): StrategyVersionContent {
  return { ...DEMO_STRATEGY_CONTENT, ...overrides }
}

function issueMessages(result: { success: boolean; error?: { issues: Array<{ message: string }> } }): string[] {
  return result.success ? [] : (result.error?.issues ?? []).map((issue) => issue.message)
}

describe('strategy version validators', () => {
  it('accepts the demo strategy content', () => {
    expect(publishableVersionContentSchema.safeParse(DEMO_STRATEGY_CONTENT).success).toBe(true)
  })

  it('refuses weights that do not sum to 100', () => {
    const result = strategyVersionContentSchema.safeParse(content({ weights: { fit: 40, warmth: 30, timing: 20 } }))
    expect(issueMessages(result)).toContain('bizdev_playbooks.errors.weightsSum')
    const over = strategyVersionContentSchema.safeParse(content({ weights: { fit: 50, warmth: 30, timing: 30 } }))
    expect(issueMessages(over)).toContain('bizdev_playbooks.errors.weightsSum')
  })

  it('refuses non-integer or negative weights', () => {
    expect(strategyVersionContentSchema.safeParse(content({ weights: { fit: 40.5, warmth: 29.5, timing: 30 } })).success).toBe(false)
    expect(strategyVersionContentSchema.safeParse(content({ weights: { fit: 110, warmth: -10, timing: 0 } })).success).toBe(false)
  })

  it('requires 0 < warm < hot <= 100', () => {
    expect(strategyVersionContentSchema.safeParse(content({ bandThresholds: { hot: 70, warm: 45 } })).success).toBe(true)
    expect(strategyVersionContentSchema.safeParse(content({ bandThresholds: { hot: 100, warm: 99 } })).success).toBe(true)
    expect(issueMessages(strategyVersionContentSchema.safeParse(content({ bandThresholds: { hot: 45, warm: 45 } })))).toContain(
      'bizdev_playbooks.errors.thresholdsOrder',
    )
    expect(issueMessages(strategyVersionContentSchema.safeParse(content({ bandThresholds: { hot: 40, warm: 60 } })))).toContain(
      'bizdev_playbooks.errors.thresholdsOrder',
    )
    expect(strategyVersionContentSchema.safeParse(content({ bandThresholds: { hot: 101, warm: 50 } })).success).toBe(false)
    expect(strategyVersionContentSchema.safeParse(content({ bandThresholds: { hot: 50, warm: 0 } })).success).toBe(false)
  })

  it('refuses a size range where min exceeds max', () => {
    const result = strategyVersionContentSchema.safeParse(content({ sizeMin: 2000, sizeMax: 200 }))
    expect(issueMessages(result)).toContain('bizdev_playbooks.errors.sizeRange')
  })

  it('refuses more than 10 target seats or triggers and over-long text instead of truncating', () => {
    const seats = Array.from({ length: 11 }, (_, index) => ({ title: `Seat ${index}`, priority: 1 }))
    expect(strategyVersionContentSchema.safeParse(content({ targetSeats: seats })).success).toBe(false)
    const triggers = Array.from({ length: 11 }, (_, index) => ({ key: `trigger:t${index}`, label: `T${index}`, maxAgeDays: 30 }))
    expect(strategyVersionContentSchema.safeParse(content({ triggers })).success).toBe(false)
    expect(strategyVersionContentSchema.safeParse(content({ segment: 'x'.repeat(501) })).success).toBe(false)
  })

  it('normalizes industries to lower case and geographies to upper case ISO codes', () => {
    const parsed = strategyVersionContentSchema.parse(content({ industries: ['Logistics'], geographies: ['de'] }))
    expect(parsed.industries).toEqual(['logistics'])
    expect(parsed.geographies).toEqual(['DE'])
    expect(strategyVersionContentSchema.safeParse(content({ geographies: ['DEU'] })).success).toBe(false)
  })

  it('refuses duplicate trigger keys and malformed trigger keys', () => {
    const duplicate = strategyVersionContentSchema.safeParse(
      content({
        triggers: [
          { key: 'trigger:new_coo', label: 'A', maxAgeDays: 10 },
          { key: 'trigger:new_coo', label: 'B', maxAgeDays: 20 },
        ],
      }),
    )
    expect(issueMessages(duplicate)).toContain('bizdev_playbooks.errors.duplicateTriggerKey')
    expect(strategyVersionContentSchema.safeParse(content({ triggers: [{ key: 'New COO', label: 'A', maxAgeDays: 10 }] })).success).toBe(false)
  })

  it('requires a segment only when publishing', () => {
    expect(strategyVersionContentSchema.safeParse(DEFAULT_VERSION_CONTENT).success).toBe(true)
    expect(issueMessages(publishableVersionContentSchema.safeParse(DEFAULT_VERSION_CONTENT))).toContain(
      'bizdev_playbooks.errors.segmentRequired',
    )
  })

  it('validates partial create and update payloads', () => {
    expect(strategyCreateSchema.safeParse({ name: 'Test', weights: { fit: 50, warmth: 25, timing: 25 } }).success).toBe(true)
    expect(strategyCreateSchema.safeParse({ name: 'Test', weights: { fit: 50, warmth: 25, timing: 20 } }).success).toBe(false)
    expect(strategyCreateSchema.safeParse({ name: '' }).success).toBe(false)
    expect(strategyCreateSchema.safeParse({ name: 'x'.repeat(201) }).success).toBe(false)
    const id = '11111111-1111-4111-8111-111111111111'
    expect(strategyVersionUpdateSchema.safeParse({ id, weights: { fit: 34, warmth: 33, timing: 33 } }).success).toBe(true)
    expect(strategyVersionUpdateSchema.safeParse({ id, sizeMin: 10, sizeMax: 5 }).success).toBe(false)
    expect(strategyVersionUpdateSchema.safeParse({ id, changelog: 'x'.repeat(1001) }).success).toBe(false)
  })
})

describe('content hash', () => {
  it('is stable across key order, set ordering and casing of industries and geographies', () => {
    const reordered = normalizeVersionContent({
      ...DEMO_STRATEGY_CONTENT,
      industries: ['3PL', 'Logistics', 'freight forwarding'],
      geographies: ['pl', 'CH', 'AT', 'de'],
    })
    expect(computeContentHash(reordered)).toBe(computeContentHash(DEMO_STRATEGY_CONTENT))
    expect(computeContentHash(DEMO_STRATEGY_CONTENT)).toMatch(/^[0-9a-f]{64}$/)
  })

  it('treats a numeric-string confidence threshold like the number', () => {
    expect(isSameContent({ ...DEMO_STRATEGY_CONTENT, confidenceThreshold: '0.70' }, DEMO_STRATEGY_CONTENT)).toBe(true)
  })

  it('changes when weights change, which is what the no_changes guard relies on', () => {
    const changed = content({ weights: { fit: 50, warmth: 25, timing: 25 } })
    expect(isSameContent(changed, DEMO_STRATEGY_CONTENT)).toBe(false)
    expect(isSameContent({ ...DEMO_STRATEGY_CONTENT }, DEMO_STRATEGY_CONTENT)).toBe(true)
  })

  it('reports exactly the changed fields', () => {
    expect(diffVersionContent(DEMO_STRATEGY_CONTENT, content({ weights: { fit: 50, warmth: 25, timing: 25 } }))).toEqual(['weights'])
    expect(
      diffVersionContent(DEMO_STRATEGY_CONTENT, content({ sizeMax: 3000, bandThresholds: { hot: 80, warm: 50 } })),
    ).toEqual(['sizeMax', 'bandThresholds'])
    expect(diffVersionContent(DEMO_STRATEGY_CONTENT, DEMO_STRATEGY_CONTENT)).toEqual([])
    expect(diffVersionContent(null, DEMO_STRATEGY_CONTENT)).toHaveLength(10)
  })
})
