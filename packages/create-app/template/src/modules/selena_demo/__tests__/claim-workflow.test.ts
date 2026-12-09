import { z } from 'zod'
import { workflowDefinitionDataSchema } from '@open-mercato/core/modules/workflows/data/validators'
import { evaluateExpression } from '@open-mercato/core/modules/business_rules/lib/expression-evaluator'
import { getIntegrityChecker } from '@open-mercato/enterprise/modules/agent_orchestrator/lib/sdk/integrityCheckers'
import { buildClaimHandlingWorkflowDefinition, SELENA_CLAIM_MILESTONES } from '../lib/claimHandlingWorkflow'
import { buildClaimProcessDefinitionInput } from '../lib/seedProcess'
import {
  buildSelenaIntegrityRules,
  createGateRuleChecker,
  registerSelenaIntegrityCheckers,
  SELENA_DECIDER_INTEGRITY_GATE_RULES,
  SELENA_INTEGRITY_RULES,
} from '../lib/gate/integrityCheckers'
import { buildBlockResult, gateRuleIdForIntegrityRule } from '../lib/workflowCommands'
import { claimCommunicatorResultSchema, claimDeciderResultSchema, claimResearcherResultSchema } from '../data/validators'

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

describe('selena claim handling workflow definition', () => {
  it('passes the workflows definition schema', () => {
    const parsed = workflowDefinitionDataSchema.safeParse(definition)
    if (!parsed.success) throw new Error(JSON.stringify(parsed.error.issues, null, 2))
    expect(parsed.success).toBe(true)
  })

  it('announces every process milestone from a step', () => {
    const stepMilestones = new Set(definition.steps.map((step: { milestone?: string }) => step.milestone).filter(Boolean))
    for (const milestone of SELENA_CLAIM_MILESTONES) expect(stepMilestones).toContain(milestone.key)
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
    })
  })

  it('routes the gate result to the right review task', () => {
    expect(nextStep('route', { gate: { result: { route: 'quality_manager' } } })).toBe('qm_review')
    expect(nextStep('route', { gate: { result: { route: 'advisor' } } })).toBe('advisor_review')
    expect(nextStep('route', { gate: { result: { route: 'blocked' } } })).toBe('manual_review')
    expect(nextStep('route', { gate: { result: { route: 'auto' } } })).toBe('apply')
  })

  it('evaluates the gate on the researcher outcome and records a block on guardrailBlocked', () => {
    expect(outcomeStep('decide', 'researcher')?.activities?.[0]).toMatchObject({ activityName: 'gate', config: { commandId: 'selena_demo.gate.evaluate' } })
    expect(outcomeStep('decide', 'guardrailBlocked')?.activities?.[0]).toMatchObject({ activityName: 'prep', config: { commandId: 'selena_demo.gate.record_block' } })
    expect(outcomeStep('communicate', 'approved')?.toStepId).toBe('record_reply')
    expect(outcomeStep('communicate', 'rejected')?.toStepId).toBe('closure')
  })

  it('loops back to the decider once after an R7 block and then goes to manual review', () => {
    const r7 = SELENA_INTEGRITY_RULES.find((rule) => rule.gateRuleId === 'R7')!.integrityRuleId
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

  it('builds a valid process definition with the claim.submitted event trigger', () => {
    const process = buildClaimProcessDefinitionInput('selena_demo_claim_handling_pl')
    expect(process.workflowId).toBe('selena_demo_claim_handling_pl')
    expect(process.triggers?.[0]).toMatchObject({
      kind: 'event',
      eventPattern: 'warranty_claims.claim.submitted',
      config: { contextMapping: [{ targetKey: 'claimId', sourceExpression: 'claimId' }] },
    })
    expect(process.milestones?.map((milestone) => milestone.key)).toEqual(SELENA_CLAIM_MILESTONES.map((milestone) => milestone.key))
  })
})

describe('selena integrity checkers', () => {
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
    registerSelenaIntegrityCheckers()
    registerSelenaIntegrityCheckers()
    for (const rule of SELENA_INTEGRITY_RULES) {
      expect(getIntegrityChecker(rule.checkerId)).toBeDefined()
      expect(rule.integrityRuleId).toMatch(/^[A-Za-z0-9][A-Za-z0-9_.-]*$/)
      expect(gateRuleIdForIntegrityRule(rule.integrityRuleId)).toBe(rule.gateRuleId)
    }
  })

  it('attaches R2, R3, R4 (flag) and R7 (block) to the decider', () => {
    expect(buildSelenaIntegrityRules(SELENA_DECIDER_INTEGRITY_GATE_RULES).map((rule) => [rule.id, rule.onViolation])).toEqual([
      ['selena_r2_value_over_2000_eur', 'flag'],
      ['selena_r3_strategic_customer', 'flag'],
      ['selena_r4_confidence_below_0_75', 'flag'],
      ['selena_r7_rejection_contradicts_temperature', 'block'],
    ])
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

describe('selena agent output schemas', () => {
  it.each([
    ['researcher', claimResearcherResultSchema],
    ['decider', claimDeciderResultSchema],
    ['communicator', claimCommunicatorResultSchema],
  ])('%s output lists every property as required (strict structured output)', (_name, schema) => {
    const missing: string[] = []
    collectNonRequiredProperties(z.toJSONSchema(schema, { io: 'input' }) as JsonSchemaNode, '$', missing)
    expect(missing).toEqual([])
  })
})
