import type {
  ClaimDispositionProposal,
  ClaimEvidence,
  GateRuleResult,
  GateSummary,
  SelenaDemoSettings,
  SelenaGateRoute,
  SelenaGateRuleId,
} from '../../data/validators'

export const SELENA_GATE_THRESHOLDS = {
  qualityManagerValueEur: 2000,
  minConfidence: 0.75,
  autoExecuteMaxValueEur: 500,
  autoExecuteMinConfidence: 0.9,
  maxGoodwillDiscountPct: 10,
} as const

export const SELENA_ACTIVE_GATE_RULES: readonly SelenaGateRuleId[] = ['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8', 'R9']

export const SELENA_REMEDY_GATE_RULES: readonly SelenaGateRuleId[] = ['R5', 'R6']

export type SelenaCustomerSegment = 'standard' | 'strategic'

export type GateRuleInput = {
  evidence: ClaimEvidence
  proposal: ClaimDispositionProposal | null
  customerSegment: SelenaCustomerSegment | null
  goodwillDiscountPct: number | null
  lotAlertActive: boolean
}

type RuleFn = (input: GateRuleInput) => GateRuleResult

function amountOf(evidence: ClaimEvidence): number {
  return Number.isFinite(evidence.claimValue.amount) ? evidence.claimValue.amount : 0
}

export const ruleR1: RuleFn = ({ evidence, proposal }) => ({
  ruleId: 'R1',
  fired: proposal?.proposedStatus === 'accepted' && !evidence.lotNumber,
  effect: 'reject',
  reasonCode: 'r1_accepted_without_lot',
  facts: { proposedStatus: proposal?.proposedStatus ?? null, lotNumber: evidence.lotNumber },
})

export const ruleR2: RuleFn = ({ evidence }) => ({
  ruleId: 'R2',
  fired: amountOf(evidence) > SELENA_GATE_THRESHOLDS.qualityManagerValueEur,
  effect: 'quality_manager',
  reasonCode: 'r2_value_over_threshold',
  facts: {
    amount: amountOf(evidence),
    currency: evidence.claimValue.currency,
    threshold: SELENA_GATE_THRESHOLDS.qualityManagerValueEur,
  },
})

export const ruleR3: RuleFn = ({ customerSegment }) => ({
  ruleId: 'R3',
  fired: customerSegment === 'strategic',
  effect: 'quality_manager',
  reasonCode: 'r3_strategic_customer',
  facts: { segment: customerSegment },
})

export const ruleR4: RuleFn = ({ proposal }) => ({
  ruleId: 'R4',
  fired: proposal !== null && proposal.confidence < SELENA_GATE_THRESHOLDS.minConfidence,
  effect: 'technical_advisor',
  reasonCode: 'r4_low_confidence',
  facts: { confidence: proposal?.confidence ?? null, threshold: SELENA_GATE_THRESHOLDS.minConfidence },
})

export const ruleR5: RuleFn = ({ proposal }) => ({
  ruleId: 'R5',
  fired: proposal?.suggestedRemedy === 'credit_note',
  effect: 'quality_manager',
  reasonCode: 'r5_credit_note',
  facts: { suggestedRemedy: proposal?.suggestedRemedy ?? null },
})

export const ruleR6: RuleFn = ({ goodwillDiscountPct }) => ({
  ruleId: 'R6',
  fired: goodwillDiscountPct !== null && goodwillDiscountPct > SELENA_GATE_THRESHOLDS.maxGoodwillDiscountPct,
  effect: 'quality_manager',
  reasonCode: 'r6_goodwill_over_threshold',
  facts: { discountPct: goodwillDiscountPct, threshold: SELENA_GATE_THRESHOLDS.maxGoodwillDiscountPct },
})

export const ruleR7: RuleFn = ({ evidence, proposal }) => {
  const ambient = evidence.ambientTempC
  const range = evidence.productTempRange
  const withinRange = ambient !== null && ambient >= range.minC && ambient <= range.maxC
  return {
    ruleId: 'R7',
    fired: proposal?.proposedStatus === 'rejected_application_error' && withinRange,
    effect: 'reject',
    reasonCode: 'r7_rejection_contradicts_evidence',
    facts: { ambientTempC: ambient, minC: range.minC, maxC: range.maxC, proposedStatus: proposal?.proposedStatus ?? null },
  }
}

export const ruleR9: RuleFn = ({ lotAlertActive, evidence }) => ({
  ruleId: 'R9',
  fired: lotAlertActive,
  effect: 'hold_close',
  reasonCode: 'r9_lot_alert_active',
  facts: { lotNumber: evidence.lotNumber },
})

const BLOCKING_RULES: readonly SelenaGateRuleId[] = ['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R9']

export function ruleR8(input: GateRuleInput, others: readonly GateRuleResult[]): GateRuleResult {
  const blocked = others.some((result) => result.fired && BLOCKING_RULES.includes(result.ruleId))
  const confidence = input.proposal?.confidence ?? 0
  const amount = amountOf(input.evidence)
  return {
    ruleId: 'R8',
    fired:
      !blocked &&
      input.proposal !== null &&
      amount < SELENA_GATE_THRESHOLDS.autoExecuteMaxValueEur &&
      confidence >= SELENA_GATE_THRESHOLDS.autoExecuteMinConfidence,
    effect: 'auto_allowed',
    reasonCode: 'r8_auto_execution_allowed',
    facts: {
      amount,
      maxAmount: SELENA_GATE_THRESHOLDS.autoExecuteMaxValueEur,
      confidence: input.proposal?.confidence ?? null,
      minConfidence: SELENA_GATE_THRESHOLDS.autoExecuteMinConfidence,
    },
  }
}

const RULES: Record<Exclude<SelenaGateRuleId, 'R8'>, RuleFn> = {
  R1: ruleR1,
  R2: ruleR2,
  R3: ruleR3,
  R4: ruleR4,
  R5: ruleR5,
  R6: ruleR6,
  R7: ruleR7,
  R9: ruleR9,
}

export function evaluateGateRule(ruleId: SelenaGateRuleId, input: GateRuleInput): GateRuleResult {
  if (ruleId === 'R8') return ruleR8(input, evaluateAllRules(input, BLOCKING_RULES))
  return RULES[ruleId](input)
}

export function evaluateAllRules(input: GateRuleInput, ruleIds: readonly SelenaGateRuleId[]): GateRuleResult[] {
  const nonAuto = ruleIds.filter((ruleId): ruleId is Exclude<SelenaGateRuleId, 'R8'> => ruleId !== 'R8')
  const results = nonAuto.map((ruleId) => RULES[ruleId](input))
  if (ruleIds.includes('R8')) results.push(ruleR8(input, results))
  return results
}

export function resolveGateRoute(fired: readonly GateRuleResult[], autoExecute: boolean): SelenaGateRoute {
  const active = fired.filter((result) => result.fired)
  if (active.some((result) => result.effect === 'reject')) return 'blocked'
  if (active.some((result) => result.effect === 'quality_manager')) return 'quality_manager'
  if (autoExecute && active.some((result) => result.effect === 'auto_allowed')) return 'auto'
  return 'advisor'
}

export function evaluateGate(
  input: GateRuleInput,
  settings: Pick<SelenaDemoSettings, 'autoExecute'>,
  ruleIds: readonly SelenaGateRuleId[] = SELENA_ACTIVE_GATE_RULES,
): GateSummary {
  const results = evaluateAllRules(input, ruleIds)
  const fired = results.filter((result) => result.fired)
  return { route: resolveGateRoute(fired, settings.autoExecute), fired, autoExecute: settings.autoExecute }
}

export function maxGoodwillDiscountPct(discounts: readonly number[]): number | null {
  const finite = discounts.filter((value) => Number.isFinite(value))
  return finite.length > 0 ? Math.max(...finite) : null
}

export function evaluateRemedyGate(params: {
  goodwillDiscountPct: number | null
  hasCreditNote: boolean
  remedyAlreadyApprovedByQualityManager: boolean
}): { route: 'execute' | 'quality_manager'; fired: GateRuleResult[] } {
  const r6 = ruleR6ForDiscount(params.goodwillDiscountPct)
  const r5: GateRuleResult = {
    ruleId: 'R5',
    fired: params.hasCreditNote,
    effect: 'quality_manager',
    reasonCode: 'r5_credit_note',
    facts: { creditNoteProposed: params.hasCreditNote, qualityManagerApprovedDecision: params.remedyAlreadyApprovedByQualityManager },
  }
  const fired = [r5, r6].filter((result) => result.fired)
  const needsQualityManager = r6.fired || (r5.fired && !params.remedyAlreadyApprovedByQualityManager)
  return { route: needsQualityManager ? 'quality_manager' : 'execute', fired }
}

const EMPTY_EVIDENCE: ClaimEvidence = {
  language: 'pl',
  customerId: 'n/a',
  invoiceId: null,
  sku: 'n/a',
  lotNumber: null,
  installationDate: null,
  installationCity: null,
  ambientTempC: null,
  productTempRange: { minC: 0, maxC: 0 },
  symptoms: [],
  otherClaimsSameLot: 0,
  claimValue: { amount: 0, currency: 'EUR' },
  missingData: [],
  sources: [],
}

export function ruleR6ForDiscount(goodwillDiscountPct: number | null): GateRuleResult {
  return ruleR6({ evidence: EMPTY_EVIDENCE, proposal: null, customerSegment: null, goodwillDiscountPct, lotAlertActive: false })
}

export type TemperatureAssessment = 'below_range' | 'within_range' | 'above_range' | 'unknown'

export function assessTemperature(evidence: Pick<ClaimEvidence, 'ambientTempC' | 'productTempRange'> | null): TemperatureAssessment {
  if (!evidence || evidence.ambientTempC === null) return 'unknown'
  if (evidence.ambientTempC < evidence.productTempRange.minC) return 'below_range'
  if (evidence.ambientTempC > evidence.productTempRange.maxC) return 'above_range'
  return 'within_range'
}
