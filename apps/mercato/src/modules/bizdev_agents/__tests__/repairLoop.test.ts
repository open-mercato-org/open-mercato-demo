import { validateDraft, buildDrafterInput, buildRepairInput } from '../lib/drafting'
import { decideDraftOutcome, draftFailedMessage } from '../lib/repairLoop'

const FIGURES = [{ key: 'dispatch_time', label: 'Dispatch planning time', value: '-32', unit: '%' }]
const FACT_ID = '11111111-1111-4111-8111-111111111111'

function draft(body: string, factsUsed: string[] = [FACT_ID], subject: string | null = null) {
  return { subject, body, factsUsed, figuresUsed: [] }
}

describe('drafter guards and the one-repair loop', () => {
  it('accepts a draft that uses only the hook figure and a confirmed fact', () => {
    const validation = validateDraft({
      result: draft('Hi Anna, a carrier cut dispatch planning time by 32%. Open to compare notes?'),
      channel: 'linkedin_connection_note',
      figures: FIGURES,
      confirmedFactIds: [FACT_ID],
    })
    expect(validation).toEqual({ ok: true, draft: expect.objectContaining({ factsUsed: [FACT_ID], subject: null }) })
    expect(decideDraftOutcome(1, validation)).toEqual(expect.objectContaining({ action: 'create' }))
  })

  it('asks for exactly one repair on an unlabelled number, then fails', () => {
    const validation = validateDraft({
      result: draft('Hi Anna, a carrier cut planning time by 45%. Open to compare notes?'),
      channel: 'linkedin_connection_note',
      figures: FIGURES,
      confirmedFactIds: [FACT_ID],
    })
    expect(validation.ok).toBe(false)
    if (validation.ok) return
    expect(validation.code).toBe('unlabelled_number')
    expect(validation.message).toContain('45%')
    expect(decideDraftOutcome(1, validation)).toEqual({ action: 'repair', message: validation.message })
    const second = decideDraftOutcome(2, validation)
    expect(second.action).toBe('fail')
    expect(draftFailedMessage(validation.message)).toMatch(/^Draft failed: /)
  })

  it('refuses a connection note over the channel limit', () => {
    const validation = validateDraft({
      result: draft('a'.repeat(300)),
      channel: 'linkedin_connection_note',
      figures: FIGURES,
      confirmedFactIds: [FACT_ID],
    })
    expect(validation).toEqual(expect.objectContaining({ ok: false, code: 'text_limit' }))
  })

  it('drops fact ids that are not confirmed and fails when none remain', () => {
    const validation = validateDraft({
      result: draft('Hi Anna, congrats on the new role. Open to compare notes?', ['22222222-2222-4222-8222-222222222222']),
      channel: 'linkedin_dm',
      figures: FIGURES,
      confirmedFactIds: [FACT_ID],
    })
    expect(validation).toEqual(expect.objectContaining({ ok: false, code: 'facts_required' }))
  })

  it('refuses leftover placeholders and a missing email subject', () => {
    expect(
      validateDraft({ result: draft('Hi {{name}}, open to talk?'), channel: 'linkedin_dm', figures: FIGURES, confirmedFactIds: [FACT_ID] }),
    ).toEqual(expect.objectContaining({ ok: false, code: 'placeholder_left' }))
    expect(
      validateDraft({ result: draft('Hi Anna, open to talk?'), channel: 'email', figures: FIGURES, confirmedFactIds: [FACT_ID] }),
    ).toEqual(expect.objectContaining({ ok: false, code: 'subject_required' }))
  })

  it('treats an unusable model output as a repairable error', () => {
    const validation = validateDraft({ result: { body: 42 }, channel: 'linkedin_dm', figures: FIGURES, confirmedFactIds: [FACT_ID] })
    expect(validation).toEqual(expect.objectContaining({ ok: false, code: 'invalid_output' }))
    expect(decideDraftOutcome(1, validation).action).toBe('repair')
  })

  it('carries the error text into the repair input', () => {
    const input = buildDrafterInput({
      prospectId: '33333333-3333-4333-8333-333333333333',
      personName: 'Anna',
      seatTitle: 'COO',
      companyName: 'Example',
      warmthLevel: null,
      nextAction: 'connect',
      channel: 'linkedin_connection_note',
      hook: { id: 'h', title: 'Dispatch automation', caseSummary: null, publishedCaseUrl: null, messageTemplate: null, figures: FIGURES },
      matchReason: 'industry ✓',
      facts: [{ id: FACT_ID, key: 'trigger:new_coo', value: 'New COO', observedAt: '2026-10-20', sourceUrl: 'https://example.com' }],
    })
    expect(input.limits).toEqual({ body: 299, subject: null })
    expect(input.hook.figures).toEqual(['Dispatch planning time: -32%'])
    const repair = buildRepairInput(input, { subject: null, body: 'old' }, 'bad number')
    expect(repair.repair).toEqual({ previousSubject: null, previousBody: 'old', error: 'bad number' })
    expect(input.repair).toBeNull()
  })
})
