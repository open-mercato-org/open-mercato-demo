import { buildDemoWorkflowInput } from '../lib/workflowsSeed'
import { DEMO_WORKFLOWS } from '../lib/workflowsCatalog'

describe('crm_demo workflow definitions', () => {
  it('builds valid active definitions without live triggers', () => {
    for (const key of ['intake', 'monitoring'] as const) {
      const input = buildDemoWorkflowInput(key)
      expect(input.workflowId).toBe(DEMO_WORKFLOWS[key].workflowId)
      expect(input.enabled).toBe(true)
      expect(input.lifecycle).toBe('published')
      expect((input.definition.triggers ?? []).every((trigger) => trigger.enabled === false)).toBe(true)
    }
  })

  it('branches the intake flow on completeness', () => {
    const input = buildDemoWorkflowInput('intake')
    const fromCheck = input.definition.transitions.filter((transition) => transition.fromStepId === 'check')
    expect(fromCheck.map((transition) => transition.toStepId).sort()).toEqual(['missing', 'price'])
  })

  it('builds the follow-up as a disabled draft', () => {
    const input = buildDemoWorkflowInput('followUp')
    expect(input.enabled).toBe(false)
    expect(input.lifecycle).toBe('draft')
    expect(input.definition.steps.map((step) => step.stepType)).toContain('WAIT_FOR_TIMER')
    expect(input.definition.steps.map((step) => step.stepType)).toContain('USER_TASK')
  })

  it('references only catalog steps in the rendered layout', () => {
    for (const key of ['intake', 'monitoring', 'followUp'] as const) {
      const spec = DEMO_WORKFLOWS[key]
      const stepIds = new Set(buildDemoWorkflowInput(key).definition.steps.map((step) => step.stepId))
      for (const stepId of [...spec.main, ...spec.branches.flatMap((branch) => branch.steps)]) {
        expect(stepIds.has(stepId)).toBe(true)
      }
    }
  })
})
