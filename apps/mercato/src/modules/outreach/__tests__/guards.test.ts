import {
  canTransitionOutcome,
  decideOwnerOrOperator,
  evaluateDraftGuards,
  nextOutreachState,
  type DraftGuardInput,
  type GuardMatch,
} from '../lib/guards'

const COMPANY = '11111111-1111-4111-8111-111111111111'
const OTHER_COMPANY = '22222222-2222-4222-8222-222222222222'
const HOOK = '33333333-3333-4333-8333-333333333333'
const FACT = '44444444-4444-4444-8444-444444444444'
const OWNER = '55555555-5555-4555-8555-555555555555'
const OPERATOR = '66666666-6666-4666-8666-666666666666'
const OTHER_USER = '77777777-7777-4777-8777-777777777777'

const match: GuardMatch = {
  hook: { id: HOOK, title: 'Dispatch automation' },
  reason: { useWhen: [{ field: 'company.headcount', operator: '>=', expected: 200, actual: 640, passed: true }], dontUseWhen: [] },
  rejected: [],
  closestRejection: null,
}

function baseInput(overrides: Partial<DraftGuardInput> = {}): DraftGuardInput {
  return {
    channel: 'linkedin_dm',
    subject: null,
    body: 'Hi Anna, a carrier cut dispatch planning time by −32% after automating route assignment.',
    factIds: [FACT],
    prospect: { customerCompanyId: COMPANY, outreachState: 'active' },
    pendingConnection: false,
    hook: {
      id: HOOK,
      title: 'Dispatch automation',
      status: 'live',
      channels: ['linkedin_dm', 'email'],
      publishedFigures: [{ key: 'dispatch_time', label: 'Dispatch planning time', value: '-32', unit: '%' }],
    },
    facts: [{ id: FACT, status: 'confirmed', customerCompanyId: COMPANY }],
    match,
    checkMatch: true,
    ...overrides,
  }
}

describe('draft guards', () => {
  it('passes a grounded draft and reports the figures used', () => {
    const outcome = evaluateDraftGuards(baseInput())
    expect(outcome).toEqual({
      ok: true,
      figuresUsed: [{ key: 'dispatch_time', label: 'Dispatch planning time', value: '-32', unit: '%' }],
    })
  })

  it('refuses a draft that uses a Likely fact', () => {
    const outcome = evaluateDraftGuards(baseInput({ facts: [{ id: FACT, status: 'likely', customerCompanyId: COMPANY }] }))
    expect(outcome.ok).toBe(false)
    if (outcome.ok) return
    expect(outcome.violation).toMatchObject({ status: 422, code: 'draft_requires_confirmed_facts', field: 'factsUsed' })
    expect(outcome.violation.details.offenders).toEqual([{ factId: FACT, reason: 'not_confirmed', status: 'likely' }])
  })

  it('refuses a draft without facts and a fact of another company', () => {
    expect(evaluateDraftGuards(baseInput({ factIds: [] }))).toMatchObject({ ok: false, violation: { code: 'draft_requires_confirmed_facts' } })
    const other = evaluateDraftGuards(baseInput({ facts: [{ id: FACT, status: 'confirmed', customerCompanyId: OTHER_COMPANY }] }))
    expect(other).toMatchObject({ ok: false, violation: { code: 'draft_requires_confirmed_facts' } })
  })

  it('refuses a draft on a Draft hook or a channel the hook does not allow', () => {
    const draftHook = evaluateDraftGuards(baseInput({ hook: { ...baseInput().hook!, status: 'draft' } }))
    expect(draftHook).toMatchObject({ ok: false, violation: { status: 422, code: 'hook_not_live' } })
    const wrongChannel = evaluateDraftGuards(baseInput({ channel: 'intro_request' }))
    expect(wrongChannel).toMatchObject({ ok: false, violation: { code: 'hook_not_live', details: { reason: 'channel' } } })
  })

  it('refuses everything while a connection request is pending', () => {
    expect(evaluateDraftGuards(baseInput({ pendingConnection: true }))).toMatchObject({
      ok: false,
      violation: { status: 409, code: 'connection_pending' },
    })
  })

  it('refuses a new draft for an on-hold prospect', () => {
    expect(evaluateDraftGuards(baseInput({ prospect: { customerCompanyId: COMPANY, outreachState: 'on_hold' } }))).toMatchObject({
      ok: false,
      violation: { status: 409, code: 'prospect_on_hold' },
    })
  })

  it('refuses when the matcher no longer picks the hook', () => {
    const outcome = evaluateDraftGuards(baseInput({ match: { ...match, hook: null } }))
    expect(outcome).toMatchObject({ ok: false, violation: { code: 'hook_no_longer_matches' } })
    expect(evaluateDraftGuards(baseInput({ match: { ...match, hook: null }, checkMatch: false })).ok).toBe(true)
  })

  it('refuses an unlabelled number and over-limit text', () => {
    const numbers = evaluateDraftGuards(baseInput({ body: 'We cut planning time by 45%.' }))
    expect(numbers).toMatchObject({ ok: false, violation: { code: 'unlabelled_number', details: { token: '45%', allowed: ['-32%'] } } })
    const tooLong = evaluateDraftGuards(baseInput({ body: 'a'.repeat(1001) }))
    expect(tooLong).toMatchObject({ ok: false, violation: { code: 'text_limit', details: { count: 1001, limit: 1000 } } })
  })
})

describe('approve authorization', () => {
  const base = { systemActor: false, isAgent: false, ownerUserId: OWNER, operatorUserId: OPERATOR }

  it('allows the owner and the delegated operator', () => {
    expect(decideOwnerOrOperator({ ...base, actorUserId: OWNER })).toEqual({ allowed: true, role: 'owner' })
    expect(decideOwnerOrOperator({ ...base, actorUserId: OPERATOR })).toEqual({ allowed: true, role: 'operator' })
  })

  it('refuses another user', () => {
    expect(decideOwnerOrOperator({ ...base, actorUserId: OTHER_USER })).toEqual({ allowed: false, code: 'not_owner_or_operator' })
  })

  it('refuses an agent principal even when it is recorded as the owner', () => {
    expect(decideOwnerOrOperator({ ...base, actorUserId: OWNER, isAgent: true })).toEqual({ allowed: false, code: 'agent_not_allowed' })
  })

  it('refuses an anonymous caller unless it is the system actor', () => {
    expect(decideOwnerOrOperator({ ...base, actorUserId: null })).toEqual({ allowed: false, code: 'not_owner_or_operator' })
    expect(decideOwnerOrOperator({ ...base, actorUserId: null, systemActor: true })).toEqual({ allowed: true, role: 'system' })
  })
})

describe('touch outcomes and state', () => {
  it('allows accepting a pending connection request but never sweeping it to no_reply', () => {
    expect(canTransitionOutcome('connection_request', 'pending', 'accepted')).toBe(true)
    expect(canTransitionOutcome('connection_request', 'pending', 'no_reply')).toBe(false)
    expect(canTransitionOutcome('message', 'pending', 'accepted')).toBe(false)
    expect(canTransitionOutcome('message', 'call_booked', 'replied')).toBe(false)
  })

  it('maps touches to outreach states', () => {
    expect(nextOutreachState({ action: 'connection_request', outcome: 'pending' }, 'active')).toBe('awaiting_connection')
    expect(nextOutreachState({ action: 'connection_request', outcome: 'accepted' }, 'awaiting_connection')).toBe('active')
    expect(nextOutreachState({ action: 'message', outcome: 'replied' }, 'follow_up_due')).toBe('active')
    expect(nextOutreachState({ action: 'message', outcome: 'call_booked' }, 'active')).toBe('converted')
    expect(nextOutreachState({ action: 'follow_up', outcome: 'pending' }, 'follow_up_due')).toBe('active')
    expect(nextOutreachState({ action: 'message', outcome: 'no_reply' }, 'active')).toBeNull()
  })
})
