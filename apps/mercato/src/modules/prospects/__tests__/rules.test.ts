import { decideTakeOver, normalizeDomain, parseHeadcount, resolveFactStatus, seatRoleForRank } from '../lib/rules'

const CALLER = '00000000-0000-4000-8000-0000000000aa'
const OWNER = '00000000-0000-4000-8000-0000000000bb'

describe('fact status by confidence threshold', () => {
  it.each([
    [0.69, 0.7, 'likely'],
    [0.7, 0.7, 'confirmed'],
    [0.95, 0.7, 'confirmed'],
    [0.5, 0.4, 'confirmed'],
    [0.5, 0.6, 'likely'],
  ])('agent confidence %f with threshold %f is %s', (confidence, threshold, status) => {
    expect(resolveFactStatus({ origin: 'agent', confidence, confidenceThreshold: threshold })).toBe(status)
  })

  it('confirms human facts regardless of confidence', () => {
    expect(resolveFactStatus({ origin: 'human', confidence: 0.1, confidenceThreshold: 0.9 })).toBe('confirmed')
    expect(resolveFactStatus({ origin: 'human', confidence: null, confidenceThreshold: null })).toBe('confirmed')
  })

  it('falls back to 0.7 and treats a missing agent confidence as 0', () => {
    expect(resolveFactStatus({ origin: 'agent', confidence: 0.7, confidenceThreshold: null })).toBe('confirmed')
    expect(resolveFactStatus({ origin: 'agent', confidence: 0.69, confidenceThreshold: undefined })).toBe('likely')
    expect(resolveFactStatus({ origin: 'agent', confidence: null, confidenceThreshold: 0.7 })).toBe('likely')
  })
})

describe('take-over rule', () => {
  it('allows a caller with a stronger connection', () => {
    expect(
      decideTakeOver({ callerUserId: CALLER, ownerUserId: OWNER, callerStrength: 'knows', ownerStrength: 'met', canReassign: false }),
    ).toEqual({ allowed: true, mode: 'warmer' })
    expect(
      decideTakeOver({ callerUserId: CALLER, ownerUserId: OWNER, callerStrength: 'met', ownerStrength: null, canReassign: false }),
    ).toEqual({ allowed: true, mode: 'warmer' })
  })

  it('refuses an equal or weaker connection', () => {
    expect(
      decideTakeOver({ callerUserId: CALLER, ownerUserId: OWNER, callerStrength: 'knows', ownerStrength: 'knows', canReassign: false }),
    ).toEqual({ allowed: false, reason: 'not_warmer' })
    expect(
      decideTakeOver({ callerUserId: CALLER, ownerUserId: OWNER, callerStrength: null, ownerStrength: null, canReassign: false }),
    ).toEqual({ allowed: false, reason: 'not_warmer' })
    expect(
      decideTakeOver({ callerUserId: CALLER, ownerUserId: OWNER, callerStrength: 'met', ownerStrength: 'knows_well', canReassign: false }),
    ).toEqual({ allowed: false, reason: 'not_warmer' })
  })

  it('lets a manager always take over', () => {
    expect(
      decideTakeOver({ callerUserId: CALLER, ownerUserId: OWNER, callerStrength: null, ownerStrength: 'knows_well', canReassign: true }),
    ).toEqual({ allowed: true, mode: 'manager' })
  })

  it('refuses taking over your own prospect', () => {
    expect(
      decideTakeOver({ callerUserId: OWNER, ownerUserId: OWNER, callerStrength: 'knows', ownerStrength: 'knows', canReassign: true }),
    ).toEqual({ allowed: false, reason: 'already_owner' })
  })

  it('lets a manager who owns the prospect reassign it to someone else', () => {
    expect(
      decideTakeOver({ callerUserId: OWNER, ownerUserId: OWNER, targetUserId: CALLER, callerStrength: null, ownerStrength: null, canReassign: true }),
    ).toEqual({ allowed: true, mode: 'manager' })
  })
})

describe('helpers', () => {
  it('maps rank to role', () => {
    expect(seatRoleForRank(1)).toBe('champion')
    expect(seatRoleForRank(2)).toBe('backup')
    expect(seatRoleForRank(3)).toBe('backup')
  })

  it('normalises domains', () => {
    expect(normalizeDomain('https://www.Example.com/path?x=1')).toBe('example.com')
    expect(normalizeDomain('example.com.')).toBe('example.com')
    expect(normalizeDomain('  ')).toBeNull()
  })

  it('parses headcount values', () => {
    expect(parseHeadcount('1,200')).toBe(1200)
    expect(parseHeadcount('1 200')).toBe(1200)
    expect(parseHeadcount('200-500')).toBeNull()
    expect(parseHeadcount(42)).toBe(42)
  })
})
