import type { ClaimDispositionProposal, ClaimEvidence } from '../data/validators'
import {
  evaluateGate,
  evaluateGateRule,
  resolveGateRoute,
  ruleR1,
  ruleR2,
  ruleR3,
  ruleR4,
  ruleR5,
  ruleR6,
  ruleR7,
  ruleR9,
  type GateRuleInput,
} from '../lib/gate/rules'

function evidence(overrides: Partial<ClaimEvidence> = {}): ClaimEvidence {
  return {
    language: 'pt',
    customerId: 'cust-1',
    invoiceId: 'inv-1',
    sku: 'FOAM-PRO65-S',
    lotNumber: 'L2611-0312',
    installationDate: '2026-12-02',
    installationCity: 'Bragança',
    ambientTempC: -6,
    productTempRange: { minC: 5, maxC: 35 },
    symptoms: ['no_expansion'],
    otherClaimsSameLot: 0,
    claimValue: { amount: 235.2, currency: 'EUR' },
    missingData: [],
    sources: [{ type: 'claim', ref: '/backend/warranty_claims/x' }],
    ...overrides,
  }
}

function proposal(overrides: Partial<ClaimDispositionProposal> = {}): ClaimDispositionProposal {
  return {
    proposedStatus: 'rejected_application_error',
    confidence: 0.92,
    rationale: 'Temperatura poniżej zakresu.',
    evidenceRefs: [],
    suggestedRemedy: 'goodwill_discount',
    remedyValue: null,
    ...overrides,
  }
}

function input(overrides: Partial<GateRuleInput> = {}): GateRuleInput {
  return {
    evidence: evidence(),
    proposal: proposal(),
    customerSegment: 'standard',
    goodwillDiscountPct: null,
    lotAlertActive: false,
    ...overrides,
  }
}

describe('selena gate rule R1 (accepted without lot)', () => {
  it('fires only for an accepted proposal with no lot number', () => {
    expect(ruleR1(input({ evidence: evidence({ lotNumber: null }), proposal: proposal({ proposedStatus: 'accepted' }) })).fired).toBe(true)
    expect(ruleR1(input({ proposal: proposal({ proposedStatus: 'accepted' }) })).fired).toBe(false)
    expect(ruleR1(input({ evidence: evidence({ lotNumber: null }) })).fired).toBe(false)
  })
})

describe('selena gate rule R2 (value over 2000 EUR)', () => {
  it.each([
    [1999.99, false],
    [2000, false],
    [2000.01, true],
    [3072, true],
  ])('amount %p fires=%p', (amount, fired) => {
    expect(ruleR2(input({ evidence: evidence({ claimValue: { amount, currency: 'EUR' } }) })).fired).toBe(fired)
  })
})

describe('selena gate rule R3 (strategic customer)', () => {
  it('fires for strategic only', () => {
    expect(ruleR3(input({ customerSegment: 'strategic' })).fired).toBe(true)
    expect(ruleR3(input({ customerSegment: 'standard' })).fired).toBe(false)
    expect(ruleR3(input({ customerSegment: null })).fired).toBe(false)
  })
})

describe('selena gate rule R4 (confidence below 0.75)', () => {
  it.each([
    [0.74, true],
    [0.749, true],
    [0.75, false],
    [0.9, false],
  ])('confidence %p fires=%p', (confidence, fired) => {
    expect(ruleR4(input({ proposal: proposal({ confidence }) })).fired).toBe(fired)
  })

  it('does not fire without a proposal', () => {
    expect(ruleR4(input({ proposal: null })).fired).toBe(false)
  })
})

describe('selena gate rules R5, R6, R9', () => {
  it('R5 fires for a credit note remedy', () => {
    expect(ruleR5(input({ proposal: proposal({ suggestedRemedy: 'credit_note' }) })).fired).toBe(true)
    expect(ruleR5(input()).fired).toBe(false)
  })

  it('R6 fires strictly above 10%', () => {
    expect(ruleR6(input({ goodwillDiscountPct: 10 })).fired).toBe(false)
    expect(ruleR6(input({ goodwillDiscountPct: 10.5 })).fired).toBe(true)
    expect(ruleR6(input({ goodwillDiscountPct: null })).fired).toBe(false)
  })

  it('R9 fires with an active lot alert', () => {
    expect(ruleR9(input({ lotAlertActive: true })).fired).toBe(true)
    expect(ruleR9(input()).fired).toBe(false)
  })
})

describe('selena gate rule R7 (rejection contradicts temperature)', () => {
  it.each([
    [-6, false],
    [4.9, false],
    [5, true],
    [20, true],
    [35, true],
    [35.1, false],
  ])('ambient %p °C fires=%p for an application-error rejection', (ambientTempC, fired) => {
    expect(ruleR7(input({ evidence: evidence({ ambientTempC }) })).fired).toBe(fired)
  })

  it('does not fire when the ambient temperature is unknown', () => {
    expect(ruleR7(input({ evidence: evidence({ ambientTempC: null }) })).fired).toBe(false)
  })

  it('does not fire for other statuses', () => {
    expect(ruleR7(input({ evidence: evidence({ ambientTempC: 20 }), proposal: proposal({ proposedStatus: 'accepted' }) })).fired).toBe(false)
  })
})

describe('selena gate rule R8 (auto-execution)', () => {
  it.each([
    [499.99, 0.9, true],
    [500, 0.95, false],
    [100, 0.89, false],
    [100, 0.9, true],
  ])('amount %p and confidence %p fires=%p', (amount, confidence, fired) => {
    const result = evaluateGateRule('R8', input({ evidence: evidence({ claimValue: { amount, currency: 'EUR' } }), proposal: proposal({ confidence }) }))
    expect(result.fired).toBe(fired)
  })

  it('never fires when a blocking rule fired', () => {
    expect(evaluateGateRule('R8', input({ customerSegment: 'strategic' })).fired).toBe(false)
  })
})

describe('selena gate route', () => {
  it('routes PT-1 (low value, standard customer, confident) to the advisor unless auto-execute is on', () => {
    expect(evaluateGate(input(), { autoExecute: false }).route).toBe('advisor')
    expect(evaluateGate(input(), { autoExecute: true }).route).toBe('auto')
  })

  it('routes PL-1 (3072 EUR, strategic) to the quality manager with R2 and R3 fired', () => {
    const summary = evaluateGate(
      input({
        evidence: evidence({ claimValue: { amount: 3072, currency: 'EUR' }, ambientTempC: 8, productTempRange: { minC: 5, maxC: 30 } }),
        proposal: proposal({ proposedStatus: 'lab_test_required', confidence: 0.8 }),
        customerSegment: 'strategic',
      }),
      { autoExecute: true },
    )
    expect(summary.route).toBe('quality_manager')
    expect(summary.fired.map((rule) => rule.ruleId).sort()).toEqual(['R2', 'R3'])
  })

  it('routes a contradicting rejection to blocked', () => {
    const summary = evaluateGate(input({ evidence: evidence({ ambientTempC: 12 }) }), { autoExecute: false })
    expect(summary.route).toBe('blocked')
    expect(summary.fired.map((rule) => rule.ruleId)).toContain('R7')
  })

  it('prefers reject over quality manager over advisor', () => {
    const reject = ruleR7(input({ evidence: evidence({ ambientTempC: 12 }) }))
    const qm = ruleR2(input({ evidence: evidence({ claimValue: { amount: 5000, currency: 'EUR' } }) }))
    const advisor = ruleR4(input({ proposal: proposal({ confidence: 0.1 }) }))
    expect(resolveGateRoute([advisor, qm, reject], true)).toBe('blocked')
    expect(resolveGateRoute([advisor, qm], true)).toBe('quality_manager')
    expect(resolveGateRoute([advisor], true)).toBe('advisor')
  })

  it('emits reason codes that satisfy the integrity violation pattern', () => {
    for (const ruleId of ['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8', 'R9'] as const) {
      expect(evaluateGateRule(ruleId, input()).reasonCode).toMatch(/^[a-z0-9_.:-]{1,64}$/)
    }
  })
})
