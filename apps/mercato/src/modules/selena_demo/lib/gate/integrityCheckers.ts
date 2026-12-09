import { z } from 'zod'
import {
  getIntegrityChecker,
  registerIntegrityChecker,
  type IntegrityCheckerFn,
} from '@open-mercato/enterprise/modules/agent_orchestrator/lib/sdk/integrityCheckers'
import type { IntegrityRuleInput } from '@open-mercato/enterprise/modules/agent_orchestrator/data/validators'
import {
  claimDispositionProposalSchema,
  claimEvidenceSchema,
  type SelenaGateRuleId,
} from '../../data/validators'
import { evaluateGateRule, type GateRuleInput } from './rules'

type IntegrityEffect = 'block' | 'flag'

type SelenaIntegrityRule = {
  gateRuleId: Exclude<SelenaGateRuleId, 'R8'>
  integrityRuleId: string
  checkerId: string
  onViolation: IntegrityEffect
}

export const SELENA_INTEGRITY_RULES: readonly SelenaIntegrityRule[] = [
  { gateRuleId: 'R1', integrityRuleId: 'selena_r1_accepted_without_lot', checkerId: 'selena_demo.gate_r1', onViolation: 'block' },
  { gateRuleId: 'R2', integrityRuleId: 'selena_r2_value_over_2000_eur', checkerId: 'selena_demo.gate_r2', onViolation: 'flag' },
  { gateRuleId: 'R3', integrityRuleId: 'selena_r3_strategic_customer', checkerId: 'selena_demo.gate_r3', onViolation: 'flag' },
  { gateRuleId: 'R4', integrityRuleId: 'selena_r4_confidence_below_0_75', checkerId: 'selena_demo.gate_r4', onViolation: 'flag' },
  { gateRuleId: 'R5', integrityRuleId: 'selena_r5_credit_note_needs_human', checkerId: 'selena_demo.gate_r5', onViolation: 'flag' },
  { gateRuleId: 'R6', integrityRuleId: 'selena_r6_goodwill_over_10_pct', checkerId: 'selena_demo.gate_r6', onViolation: 'flag' },
  { gateRuleId: 'R7', integrityRuleId: 'selena_r7_rejection_contradicts_temperature', checkerId: 'selena_demo.gate_r7', onViolation: 'block' },
  { gateRuleId: 'R9', integrityRuleId: 'selena_r9_lot_quality_alert_active', checkerId: 'selena_demo.gate_r9', onViolation: 'flag' },
]

export const SELENA_DECIDER_INTEGRITY_GATE_RULES: readonly SelenaGateRuleId[] = ['R2', 'R3', 'R4', 'R7']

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

export function registerSelenaIntegrityCheckers(): void {
  for (const rule of SELENA_INTEGRITY_RULES) {
    if (getIntegrityChecker(rule.checkerId)) continue
    registerIntegrityChecker(rule.checkerId, createGateRuleChecker(rule.gateRuleId))
  }
}

export function buildSelenaIntegrityRules(gateRuleIds: readonly SelenaGateRuleId[]): IntegrityRuleInput[] {
  return SELENA_INTEGRITY_RULES.filter((rule) => gateRuleIds.includes(rule.gateRuleId)).map((rule) => ({
    id: rule.integrityRuleId,
    kind: 'custom' as const,
    checker: rule.checkerId,
    onViolation: rule.onViolation,
  }))
}
