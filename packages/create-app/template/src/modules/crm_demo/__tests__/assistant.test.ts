import {
  assistantApplySchema,
  assistantRequestSchema,
  buildPrioritySummary,
  extractPercent,
  isValidAllowance,
  matchAssistantIntent,
  proposedAllowance,
} from '../lib/assistant'

describe('crm_demo Ask AI phrase matcher', () => {
  it.each([
    ['Add a workflow', 'add_workflow'],
    ['Dodaj workflow przypomnienia po wysłaniu oferty', 'add_workflow'],
    ['Set up a follow-up reminder', 'add_workflow'],
    ['Which leads need attention?', 'priorities'],
    ['Które leady wymagają uwagi?', 'priorities'],
    ['Pokaż priorytety', 'priorities'],
    ['Edit pricing engine', 'edit_pricing'],
    ['Zmień naddatek na docinki na 12%', 'edit_pricing'],
    ['Change the cutting allowance to 11.5%', 'edit_pricing'],
    ['Zmień cennik', 'edit_pricing'],
    ['What is the weather today?', 'unknown'],
  ])('maps "%s" to %s', (message, intent) => {
    expect(matchAssistantIntent(message).intent).toBe(intent)
  })

  it('extracts the last percentage with comma or dot decimals', () => {
    expect(extractPercent('from 10% to 12%')).toBe(12)
    expect(extractPercent('naddatek 12,5 %')).toBe(12.5)
    expect(extractPercent('no number here')).toBeNull()
    expect(matchAssistantIntent('Zmień naddatek na docinki na 12%').percent).toBe(12)
    expect(matchAssistantIntent('Edit pricing engine').percent).toBeNull()
  })

  it('proposes 12% by default and toggles back to 10% when already at 12%', () => {
    expect(proposedAllowance(10, null)).toBe(12)
    expect(proposedAllowance(12, null)).toBe(10)
    expect(proposedAllowance(10, 15)).toBe(15)
  })

  it('validates allowance range and 0.1 steps', () => {
    expect(isValidAllowance(12)).toBe(true)
    expect(isValidAllowance(12.5)).toBe(true)
    expect(isValidAllowance(12.55)).toBe(false)
    expect(isValidAllowance(-1)).toBe(false)
    expect(isValidAllowance(101)).toBe(false)
  })

  it('validates request and apply payloads', () => {
    expect(assistantRequestSchema.safeParse({ message: '  ' }).success).toBe(false)
    expect(assistantRequestSchema.safeParse({ message: 'Add a workflow', intent: 'add_workflow' }).success).toBe(true)
    expect(assistantApplySchema.safeParse({ action: 'edit_pricing', key: 'high', value: 12 }).success).toBe(true)
    expect(assistantApplySchema.safeParse({ action: 'edit_pricing', key: 'low', value: 12 }).success).toBe(false)
    expect(assistantApplySchema.safeParse({ action: 'delete_everything' }).success).toBe(false)
  })
})

describe('crm_demo Ask AI priority summary', () => {
  it('counts reasons and normalizes totals', () => {
    const summary = buildPrioritySummary(
      [
        { order: { id: 'a', companyName: 'Alder', quoteNumber: 'Q-1048', quoteTotal: '8316.00' }, reason: 'reply' },
        { order: { id: 'b', companyName: 'Northline' }, reason: 'incomplete' },
        { order: { id: 'c', companyName: 'Summit', quoteTotal: 9100 }, reason: 'draft' },
      ],
      5000,
      'EUR',
    )
    expect(summary.count).toBe(3)
    expect(summary.reasons).toEqual({ reply: 1, incomplete: 1, draft: 1 })
    expect(summary.items[0].quoteTotal).toBe(8316)
    expect(summary.items[1].dealId).toBeNull()
  })
})
