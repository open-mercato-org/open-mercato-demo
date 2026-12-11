import { z } from 'zod'
import { workflowDefinitionDataSchema } from '@open-mercato/core/modules/workflows/data/validators'
import { evaluateExpression } from '@open-mercato/core/modules/business_rules/lib/expression-evaluator'
import { getIntegrityChecker } from '@open-mercato/enterprise/modules/agent_orchestrator/lib/sdk/integrityCheckers'
import { buildClaimHandlingWorkflowDefinition, NORDIS_CLAIM_MILESTONES } from '../lib/claimHandlingWorkflow'
import { buildClaimProcessDefinitionInput } from '../lib/seedProcess'
import {
  buildNordisIntegrityRules,
  communicatorGoodwillChecker,
  createGateRuleChecker,
  registerNordisIntegrityCheckers,
  NORDIS_COMMUNICATOR_INTEGRITY_GATE_RULES,
  NORDIS_DECIDER_INTEGRITY_GATE_RULES,
  NORDIS_INTEGRITY_RULES,
} from '../lib/gate/integrityCheckers'
import { buildBlockResult, gateRuleIdForIntegrityRule } from '../lib/workflowCommands'
import { evaluateGate } from '../lib/gate/rules'
import { buildLotAlertWorkflowDefinition, NORDIS_LOT_ALERT_MILESTONES, NORDIS_LOT_ALERT_TRIGGER_EVENT } from '../lib/lotAlertWorkflow'
import { buildLotAlertProcessDefinitionInput } from '../lib/seedProcess'
import {
  claimCommunicatorResultSchema,
  claimDeciderResultSchema,
  claimResearcherResultSchema,
  lotQualityActionsResultSchema,
  lotQualityResearcherResultSchema,
} from '../data/validators'

const autoCandidate = {
  evidence: {
    language: 'pt',
    customerId: 'c',
    invoiceId: null,
    sku: 'FOAM-PRO65-S',
    lotNumber: 'L2611-0312',
    installationDate: null,
    installationCity: null,
    ambientTempC: 1,
    productTempRange: { minC: 5, maxC: 35 },
    symptoms: [],
    otherClaimsSameLot: 0,
    claimValue: { amount: 300, currency: 'EUR' },
    missingData: [],
    sources: [],
  },
  proposal: { proposedStatus: 'rejected_application_error' as const, confidence: 0.95, rationale: 'x', evidenceRefs: [], suggestedRemedy: 'goodwill_discount' as const, remedyValue: null },
  customerSegment: 'standard' as const,
  goodwillDiscountPct: null,
  lotAlertActive: false,
}

type Transition = {
  transitionId: string
  fromStepId: string
  toStepId: string
  priority?: number
  kind?: string
  outcomeKind?: string
  condition?: Parameters<typeof evaluateExpression>[0]
  activities?: Array<{ activityName: string; config: { commandId?: string } }>
}

const definition = buildClaimHandlingWorkflowDefinition()
const transitions = definition.transitions as Transition[]

function nextStep(fromStepId: string, context: Record<string, unknown>): string | null {
  const candidates = transitions
    .filter((transition) => transition.fromStepId === fromStepId && transition.kind !== 'outcome')
    .sort((left, right) => (right.priority ?? 0) - (left.priority ?? 0))
  for (const transition of candidates) {
    if (!transition.condition || evaluateExpression(transition.condition, context, { entityType: 'workflow:transition', entityId: 'test' })) {
      return transition.toStepId
    }
  }
  return null
}

function outcomeStep(fromStepId: string, outcomeKind: string): Transition | undefined {
  return transitions.find((transition) => transition.fromStepId === fromStepId && transition.kind === 'outcome' && transition.outcomeKind === outcomeKind)
}

describe('nordis claim handling workflow definition', () => {
  it('passes the workflows definition schema', () => {
    const parsed = workflowDefinitionDataSchema.safeParse(definition)
    if (!parsed.success) throw new Error(JSON.stringify(parsed.error.issues, null, 2))
    expect(parsed.success).toBe(true)
  })

  it('announces every process milestone from a step', () => {
    const stepMilestones = new Set(definition.steps.map((step: { milestone?: string }) => step.milestone).filter(Boolean))
    for (const milestone of NORDIS_CLAIM_MILESTONES) expect(stepMilestones).toContain(milestone.key)
  })

  it('assigns the approval tasks to the demo roles', () => {
    const roles = Object.fromEntries(
      definition.steps
        .filter((step: { stepType: string }) => step.stepType === 'USER_TASK')
        .map((step: { stepId: string; userTaskConfig: { assignedToRoles: string[] } }) => [step.stepId, step.userTaskConfig.assignedToRoles]),
    )
    expect(roles).toEqual({
      advisor_review: ['technical_advisor'],
      qm_review: ['quality_manager'],
      manual_review: ['technical_advisor', 'quality_manager'],
      remedy_qm_review: ['quality_manager'],
    })
  })

  it('routes the gate result to the right review task', () => {
    expect(nextStep('route', { gate: { result: { route: 'quality_manager' } } })).toBe('qm_review')
    expect(nextStep('route', { gate: { result: { route: 'advisor' } } })).toBe('advisor_review')
    expect(nextStep('route', { gate: { result: { route: 'blocked' } } })).toBe('manual_review')
    expect(nextStep('route', { gate: { result: { route: 'auto' } } })).toBe('apply')
  })

  it('evaluates the gate on the researcher outcome and records a block on guardrailBlocked', () => {
    expect(outcomeStep('decide', 'researcher')?.activities?.[0]).toMatchObject({ activityName: 'gate', config: { commandId: 'nordis_demo.gate.evaluate' } })
    expect(outcomeStep('decide', 'guardrailBlocked')?.activities?.[0]).toMatchObject({ activityName: 'prep', config: { commandId: 'nordis_demo.gate.record_block' } })
    expect(outcomeStep('communicate', 'approved')?.toStepId).toBe('remedy_gate')
    expect(outcomeStep('communicate', 'rejected')?.toStepId).toBe('closure_check')
  })

  it('loops back to the decider once after an R7 block and then goes to manual review', () => {
    const r7 = NORDIS_INTEGRITY_RULES.find((rule) => rule.gateRuleId === 'R7')!.integrityRuleId
    const first = buildBlockResult({ blockedIntegrityRuleIds: [r7], previousAttempt: 0, customerSegment: 'standard', lotAlertActive: false })
    expect(first).toMatchObject({ attempt: 1, blockRoute: 'retry', forceWrongProposal: false, gateFeedback: { ruleIds: ['R7'], attempt: 1 } })
    expect(nextStep('block_route', { prep: { result: first } })).toBe('decide')
    const second = buildBlockResult({ blockedIntegrityRuleIds: [r7], previousAttempt: first.attempt, customerSegment: 'standard', lotAlertActive: false })
    expect(second.blockRoute).toBe('manual')
    expect(nextStep('block_route', { prep: { result: second } })).toBe('manual_review')
  })

  it('applies the status only after approval', () => {
    expect(nextStep('advisor_review', { approval: 'approve' })).toBe('apply')
    expect(nextStep('advisor_review', { approval: 'reject' })).toBe('closure')
    expect(nextStep('qm_review', { approval: 'approve' })).toBe('apply')
    expect(nextStep('manual_review', { approval: 'approve', manualStatus: 'need_more_info' })).toBe('apply_manual')
    expect(nextStep('apply', {})).toBe('communicate')
  })

  it('routes remedies through the R5/R6 gate and holds closure while a lot alert is active', () => {
    expect(nextStep('remedy_gate', { remedy: { result: { route: 'quality_manager' } } })).toBe('remedy_qm_review')
    expect(nextStep('remedy_gate', { remedy: { result: { route: 'execute' } } })).toBe('record_reply')
    expect(nextStep('remedy_qm_review', { remedyApproval: 'approve' })).toBe('record_reply')
    expect(nextStep('record_reply', {})).toBe('execute_remedies')
    expect(nextStep('execute_remedies', {})).toBe('closure_check')
    expect(nextStep('closure_check', { closureCheck: { result: { hold: true } } })).toBe('await_qa')
    expect(nextStep('closure_check', { closureCheck: { result: { hold: false } } })).toBe('closure')
    expect(nextStep('await_qa', {})).toBe('closure')
    expect(nextStep('apply_manual', {})).toBe('closure_check')
  })

  it('computes routing values on incoming transitions so they reach the workflow context', () => {
    const steps = definition.steps as Array<{ stepId: string; activities?: Array<{ activityName?: string }> }>
    for (const transition of transitions) {
      const field = transition.condition?.field
      if (!field) continue
      const root = field.split('.')[0]
      const source = steps.find((step) => step.stepId === transition.fromStepId)
      expect(source?.activities?.some((activity) => activity.activityName === root) ?? false).toBe(false)
    }
    const activityNamesInto = (stepId: string) =>
      transitions.filter((transition) => transition.toStepId === stepId).map((transition) => transition.activities?.map((activity) => activity.activityName) ?? [])
    for (const names of activityNamesInto('closure_check')) expect(names).toContain('closureCheck')
    for (const names of activityNamesInto('remedy_gate')) expect(names).toContain('remedy')
  })

  it('skips the review task (auto route) only when autoExecute is on', () => {
    expect(nextStep('route', { gate: { result: evaluateGate(autoCandidate, { autoExecute: false }) } })).toBe('advisor_review')
    expect(nextStep('route', { gate: { result: evaluateGate(autoCandidate, { autoExecute: true }) } })).toBe('apply')
  })

  it('builds a valid process definition with the claim.submitted event trigger', () => {
    const process = buildClaimProcessDefinitionInput('nordis_demo_claim_handling_pl')
    expect(process.workflowId).toBe('nordis_demo_claim_handling_pl')
    expect(process.triggers?.[0]).toMatchObject({
      kind: 'event',
      eventPattern: 'warranty_claims.claim.submitted',
      config: { contextMapping: [{ targetKey: 'claimId', sourceExpression: 'claimId' }] },
    })
    expect(process.milestones?.map((milestone) => milestone.key)).toEqual(NORDIS_CLAIM_MILESTONES.map((milestone) => milestone.key))
  })
})

describe('nordis integrity checkers', () => {
  const evidence = {
    language: 'pt',
    customerId: 'c',
    invoiceId: null,
    sku: 'FOAM-PRO65-S',
    lotNumber: 'L1',
    installationDate: null,
    installationCity: null,
    ambientTempC: 12,
    productTempRange: { minC: 5, maxC: 35 },
    symptoms: [],
    otherClaimsSameLot: 0,
    claimValue: { amount: 3000, currency: 'EUR' },
    missingData: [],
    sources: [],
  }
  const output = {
    kind: 'research',
    data: { proposedStatus: 'rejected_application_error', confidence: 0.6, rationale: 'x', evidenceRefs: [], suggestedRemedy: 'none', remedyValue: null },
  }

  it('registers one checker per rule with self-explanatory, valid ids', () => {
    registerNordisIntegrityCheckers()
    registerNordisIntegrityCheckers()
    for (const rule of NORDIS_INTEGRITY_RULES) {
      expect(getIntegrityChecker(rule.checkerId)).toBeDefined()
      expect(rule.integrityRuleId).toMatch(/^[A-Za-z0-9][A-Za-z0-9_.-]*$/)
      expect(gateRuleIdForIntegrityRule(rule.integrityRuleId)).toBe(rule.gateRuleId)
    }
  })

  it('attaches R1 and R7 (block) and R2, R3, R4, R5, R9 (flag) to the decider', () => {
    expect(buildNordisIntegrityRules(NORDIS_DECIDER_INTEGRITY_GATE_RULES).map((rule) => [rule.id, rule.onViolation])).toEqual([
      ['nordis_r1_accepted_without_lot', 'block'],
      ['nordis_r2_value_over_2000_eur', 'flag'],
      ['nordis_r3_strategic_customer', 'flag'],
      ['nordis_r4_confidence_below_0_75', 'flag'],
      ['nordis_r5_credit_note_needs_human', 'flag'],
      ['nordis_r7_rejection_contradicts_temperature', 'block'],
      ['nordis_r9_lot_quality_alert_active', 'flag'],
    ])
  })

  it('attaches R6 to the communicator with its own goodwill checker', async () => {
    const rules = buildNordisIntegrityRules(NORDIS_COMMUNICATOR_INTEGRITY_GATE_RULES)
    expect(rules.map((rule) => rule.id)).toEqual(['nordis_r6_goodwill_over_10_pct'])
    const claimId = '11111111-1111-4111-8111-111111111111'
    const goodwill = (discountPct: number) => ({
      kind: 'proposal',
      proposal: {
        actions: [{ type: 'nordis_demo.goodwill.grant', payload: { claimId, goodwill: { customerId: 'c', sku: 'FOAM-PRO65-W', discountPct, validUntil: '2027-03-01' } } }],
        confidence: 0.9,
        rationale: 'x',
      },
    })
    const checker = communicatorGoodwillChecker
    expect((await checker({ input: {}, output: goodwill(12) } as never)).violations).toHaveLength(1)
    expect((await checker({ input: {}, output: goodwill(8) } as never)).violations).toHaveLength(0)
  })

  it('reports violations from the run input and output', async () => {
    const runInput = { evidence, customerSegment: 'strategic', lotAlertActive: false }
    for (const gateRuleId of ['R2', 'R3', 'R4', 'R7'] as const) {
      const result = await createGateRuleChecker(gateRuleId)({ input: runInput, output } as never)
      expect(result.violations).toHaveLength(1)
    }
    const r1 = await createGateRuleChecker('R1')({ input: runInput, output } as never)
    expect(r1.violations).toHaveLength(0)
  })

  it('reports nothing for an unparseable run', async () => {
    const result = await createGateRuleChecker('R7')({ input: { foo: 1 }, output: { data: null } } as never)
    expect(result.violations).toEqual([])
  })
})

type JsonSchemaNode = { type?: unknown; properties?: Record<string, JsonSchemaNode>; required?: string[]; items?: JsonSchemaNode; anyOf?: JsonSchemaNode[] }

function collectNonRequiredProperties(node: JsonSchemaNode, path: string, missing: string[]): void {
  if (node.properties) {
    const required = new Set(node.required ?? [])
    for (const [key, child] of Object.entries(node.properties)) {
      if (!required.has(key)) missing.push(`${path}.${key}`)
      collectNonRequiredProperties(child, `${path}.${key}`, missing)
    }
  }
  if (node.items) collectNonRequiredProperties(node.items, `${path}[]`, missing)
  for (const option of node.anyOf ?? []) collectNonRequiredProperties(option, path, missing)
}

describe('nordis agent output schemas', () => {
  it.each([
    ['researcher', claimResearcherResultSchema],
    ['decider', claimDeciderResultSchema],
    ['communicator', claimCommunicatorResultSchema],
    ['lot researcher', lotQualityResearcherResultSchema],
    ['lot actions', lotQualityActionsResultSchema],
  ])('%s output lists every property as required (strict structured output)', (_name, schema) => {
    const missing: string[] = []
    collectNonRequiredProperties(z.toJSONSchema(schema, { io: 'input' }) as JsonSchemaNode, '$', missing)
    expect(missing).toEqual([])
  })
})

describe('nordis lot quality alert workflow', () => {
  const lotDefinition = buildLotAlertWorkflowDefinition()

  it('passes the workflows definition schema', () => {
    const parsed = workflowDefinitionDataSchema.safeParse(lotDefinition)
    if (!parsed.success) throw new Error(JSON.stringify(parsed.error.issues, null, 2))
    expect(parsed.success).toBe(true)
  })

  it('announces every milestone and asks the quality manager for each proposal separately', () => {
    const steps = lotDefinition.steps as Array<{ stepId: string; milestone?: string; userTaskConfig?: { assignedToRoles: string[]; formSchema: { required: string[] } } }>
    expect(steps.map((step) => step.milestone).filter(Boolean)).toEqual(NORDIS_LOT_ALERT_MILESTONES.map((milestone) => milestone.key))
    const qa = steps.find((step) => step.stepId === 'qa_decision')
    expect(qa?.userTaskConfig?.assignedToRoles).toEqual(['quality_manager'])
    expect(qa?.userTaskConfig?.formSchema.required).toEqual(['lotBlock', 'qualitySummary', 'labTask'])
  })

  it('starts from the lot_cluster.detected event', () => {
    const process = buildLotAlertProcessDefinitionInput()
    expect(process.triggers?.[0]).toMatchObject({ kind: 'event', eventPattern: NORDIS_LOT_ALERT_TRIGGER_EVENT })
  })
})
