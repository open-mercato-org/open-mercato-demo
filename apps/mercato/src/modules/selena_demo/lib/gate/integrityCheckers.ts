import { z } from 'zod'
import {
  getIntegrityChecker,
  registerIntegrityChecker,
  type IntegrityCheckerFn,
} from '@open-mercato/enterprise/modules/agent_orchestrator/lib/sdk/integrityCheckers'
import type { IntegrityRuleInput } from '@open-mercato/enterprise/modules/agent_orchestrator/data/validators'
import {
  SELENA_GOODWILL_ACTION,
  claimDispositionProposalSchema,
  claimEvidenceSchema,
  type SelenaGateRuleId,
} from '../../data/validators'
import { evaluateGateRule, maxGoodwillDiscountPct, ruleR6ForDiscount, type GateRuleInput } from './rules'

type IntegrityEffect = 'block' | 'flag'

type SelenaIntegrityRule = {
  gateRuleId: Exclude<SelenaGateRuleId, 'R8'>
  integrityRuleId: string
  checkerId: string
  onViolation: IntegrityEffect
  label: string
  description: string
}

export const SELENA_INTEGRITY_RULES: readonly SelenaIntegrityRule[] = [
  { gateRuleId: 'R1', integrityRuleId: 'selena_r1_accepted_without_lot', checkerId: 'selena_demo.gate_r1', onViolation: 'block',
    label: 'No acceptance without a lot number',
    description: 'An accepted claim must name the production lot; without it the decision cannot be traced, so the run is blocked.',
  },
  { gateRuleId: 'R2', integrityRuleId: 'selena_r2_value_over_2000_eur', checkerId: 'selena_demo.gate_r2', onViolation: 'flag',
    label: 'Claims over 2,000 EUR need the quality manager',
    description: 'When the claimed value exceeds 2,000 EUR the proposal goes to the quality manager for review.',
  },
  { gateRuleId: 'R3', integrityRuleId: 'selena_r3_strategic_customer', checkerId: 'selena_demo.gate_r3', onViolation: 'flag',
    label: 'Strategic customers get a human review',
    description: 'Any proposal for a customer in the strategic segment is reviewed by the quality manager.',
  },
  { gateRuleId: 'R4', integrityRuleId: 'selena_r4_confidence_below_0_75', checkerId: 'selena_demo.gate_r4', onViolation: 'flag',
    label: 'Low confidence goes to a technical advisor',
    description: 'A proposal with confidence below 0.75 is routed to a technical advisor instead of being applied.',
  },
  { gateRuleId: 'R5', integrityRuleId: 'selena_r5_credit_note_needs_human', checkerId: 'selena_demo.gate_r5', onViolation: 'flag',
    label: 'Credit notes need a person',
    description: 'A proposal that suggests a credit note is never applied automatically; the quality manager approves it.',
  },
  { gateRuleId: 'R6', integrityRuleId: 'selena_r6_goodwill_over_10_pct', checkerId: 'selena_demo.gate_r6_communicator', onViolation: 'flag',
    label: 'Goodwill over 10% needs approval',
    description: 'A goodwill discount above 10% in the customer reply is held for the quality manager.',
  },
  { gateRuleId: 'R7', integrityRuleId: 'selena_r7_rejection_contradicts_temperature', checkerId: 'selena_demo.gate_r7', onViolation: 'block',
    label: 'No rejection that contradicts the temperature',
    description: "Rejecting a claim as an application error is blocked when the installation temperature was within the product's range.",
  },
  { gateRuleId: 'R9', integrityRuleId: 'selena_r9_lot_quality_alert_active', checkerId: 'selena_demo.gate_r9', onViolation: 'flag',
    label: 'Active lot quality alert holds the claim',
    description: "When the claim's lot has an open quality alert, the proposal is held for review rather than closed.",
  },
]

export const SELENA_DECIDER_INTEGRITY_GATE_RULES: readonly SelenaGateRuleId[] = ['R1', 'R2', 'R3', 'R4', 'R5', 'R7', 'R9']

export const SELENA_COMMUNICATOR_INTEGRITY_GATE_RULES: readonly SelenaGateRuleId[] = ['R6']

const deciderRunInputSchema = z
  .object({
    evidence: claimEvidenceSchema,
    customerSegment: z.enum(['standard', 'strategic']).nullable().optional(),
    lotAlertActive: z.boolean().optional(),
    goodwillDiscountPct: z.number().nullable().optional(),
  })
  .passthrough()

const deciderOutputSchema = z.object({ data: claimDispositionProposalSchema }).passthrough()

export function buildGateRuleInputFromRun(input: unknown, output: unknown): GateRuleInput | null {
  const runInput = deciderRunInputSchema.safeParse(input)
  const runOutput = deciderOutputSchema.safeParse(output)
  if (!runInput.success || !runOutput.success) return null
  return {
    evidence: runInput.data.evidence,
    proposal: runOutput.data.data,
    customerSegment: runInput.data.customerSegment ?? null,
    goodwillDiscountPct: runInput.data.goodwillDiscountPct ?? null,
    lotAlertActive: runInput.data.lotAlertActive ?? false,
  }
}

export function createGateRuleChecker(gateRuleId: Exclude<SelenaGateRuleId, 'R8'>): IntegrityCheckerFn {
  return ({ input, output }) => {
    const ruleInput = buildGateRuleInputFromRun(input, output)
    if (!ruleInput) return { violations: [] }
    const result = evaluateGateRule(gateRuleId, ruleInput)
    return { violations: result.fired ? [{ itemPath: 'data', reason: result.reasonCode }] : [] }
  }
}

const communicatorOutputSchema = z
  .object({ proposal: z.object({ actions: z.array(z.object({ type: z.string(), payload: z.unknown() }).passthrough()) }).passthrough() })
  .passthrough()

const goodwillPayloadSchema = z.object({ goodwill: z.object({ discountPct: z.number() }).passthrough() }).passthrough()

export function readGoodwillDiscounts(output: unknown): number[] {
  const parsed = communicatorOutputSchema.safeParse(output)
  if (!parsed.success) return []
  return parsed.data.proposal.actions
    .filter((action) => action.type === SELENA_GOODWILL_ACTION)
    .map((action) => goodwillPayloadSchema.safeParse(action.payload))
    .filter((result) => result.success)
    .map((result) => (result.success ? result.data.goodwill.discountPct : 0))
}

export const communicatorGoodwillChecker: IntegrityCheckerFn = ({ output }) => {
  const result = ruleR6ForDiscount(maxGoodwillDiscountPct(readGoodwillDiscounts(output)))
  return { violations: result.fired ? [{ itemPath: 'proposal', reason: result.reasonCode }] : [] }
}

export function registerSelenaIntegrityCheckers(): void {
  for (const rule of SELENA_INTEGRITY_RULES) {
    if (getIntegrityChecker(rule.checkerId)) continue
    registerIntegrityChecker(rule.checkerId, rule.gateRuleId === 'R6' ? communicatorGoodwillChecker : createGateRuleChecker(rule.gateRuleId))
  }
}

export function buildSelenaIntegrityRules(gateRuleIds: readonly SelenaGateRuleId[]): IntegrityRuleInput[] {
  return SELENA_INTEGRITY_RULES.filter((rule) => gateRuleIds.includes(rule.gateRuleId)).map((rule) => ({
    id: rule.integrityRuleId,
    kind: 'custom' as const,
    label: rule.label,
    description: rule.description,
    checker: rule.checkerId,
    onViolation: rule.onViolation,
  }))
}
