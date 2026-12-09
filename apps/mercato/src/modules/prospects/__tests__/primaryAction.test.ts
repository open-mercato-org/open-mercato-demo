import {
  pickFocusProspect,
  readOutreachSignal,
  resolveCompanyPrimaryAction,
  resolveProspectAction,
  type ProspectActionInput,
} from '../lib/primaryAction'

function prospect(overrides: Partial<ProspectActionInput> = {}): ProspectActionInput {
  return { id: 'p-1', outreachState: 'active', score: 50, nextAction: 'dm', outreach: null, ...overrides }
}

describe('readOutreachSignal', () => {
  it('returns empty signal for non-object enrichment', () => {
    expect(readOutreachSignal(undefined)).toEqual({ draftStatus: null, pendingConnection: false, followUpDueAt: null })
    expect(readOutreachSignal('x')).toEqual({ draftStatus: null, pendingConnection: false, followUpDueAt: null })
  })

  it('reads typed fields defensively', () => {
    expect(readOutreachSignal({ draftStatus: 'approved', pendingConnection: true, followUpDueAt: 7 })).toEqual({
      draftStatus: 'approved',
      pendingConnection: true,
      followUpDueAt: null,
    })
  })
})

describe('resolveProspectAction', () => {
  it('prefers approving a pending draft over everything else', () => {
    expect(resolveProspectAction(prospect({ outreachState: 'on_hold', outreach: { draftStatus: 'pending_approval' } }))).toBe('approve_draft')
  })

  it('maps outreach states to actions', () => {
    expect(resolveProspectAction(prospect({ outreachState: 'on_hold' }))).toBe('resume')
    expect(resolveProspectAction(prospect({ outreachState: 'awaiting_connection' }))).toBe('resolve_connection')
    expect(resolveProspectAction(prospect({ outreach: { pendingConnection: true } }))).toBe('resolve_connection')
    expect(resolveProspectAction(prospect({ outreachState: 'follow_up_due' }))).toBe('follow_up')
    expect(resolveProspectAction(prospect({ outreach: { draftStatus: 'approved' } }))).toBe('log_sent')
    expect(resolveProspectAction(prospect())).toBe('next_step')
  })
})

describe('pickFocusProspect', () => {
  it('returns null for an empty list', () => {
    expect(pickFocusProspect([])).toBeNull()
  })

  it('picks the most urgent action, then the highest score', () => {
    const high = prospect({ id: 'high', score: 90 })
    const urgent = prospect({ id: 'urgent', score: 10, outreach: { draftStatus: 'pending_approval' } })
    expect(pickFocusProspect([high, urgent])?.id).toBe('urgent')
    const low = prospect({ id: 'low', score: 20 })
    expect(pickFocusProspect([low, high])?.id).toBe('high')
  })

  it('treats unscored prospects as lowest', () => {
    expect(pickFocusProspect([prospect({ id: 'none', score: null }), prospect({ id: 'some', score: 0 })])?.id).toBe('some')
  })
})

describe('resolveCompanyPrimaryAction', () => {
  it('asks to approve a pending draft first', () => {
    const result = resolveCompanyPrimaryAction({
      prospects: [prospect({ id: 'a', outreach: { draftStatus: 'pending_approval' } })],
      pendingFactCount: 3,
      awaitingResearch: false,
    })
    expect(result).toEqual({ kind: 'approve_draft', prospectId: 'a' })
  })

  it('asks to confirm facts before other prospect steps', () => {
    const result = resolveCompanyPrimaryAction({ prospects: [prospect({ id: 'a' })], pendingFactCount: 2, awaitingResearch: false })
    expect(result).toEqual({ kind: 'confirm_facts', prospectId: null })
  })

  it('falls back to the focus prospect step', () => {
    const result = resolveCompanyPrimaryAction({ prospects: [prospect({ id: 'a', outreachState: 'on_hold' })], pendingFactCount: 0, awaitingResearch: false })
    expect(result).toEqual({ kind: 'resume', prospectId: 'a' })
  })

  it('reports research in progress when there is nothing to act on', () => {
    expect(resolveCompanyPrimaryAction({ prospects: [], pendingFactCount: 0, awaitingResearch: true })).toEqual({
      kind: 'await_research',
      prospectId: null,
    })
    expect(resolveCompanyPrimaryAction({ prospects: [], pendingFactCount: 0, awaitingResearch: false })).toEqual({
      kind: 'next_step',
      prospectId: null,
    })
  })
})
