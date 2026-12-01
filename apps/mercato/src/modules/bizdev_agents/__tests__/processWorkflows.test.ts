import { workflowDefinitionDataSchema } from '@open-mercato/core/modules/workflows/data/validators'
import { scoutWorkflow } from '../process-workflows/scout'
import { researchWorkflow } from '../process-workflows/research'
import { draftWorkflow, DRAFTER_INPUT_KEYS } from '../process-workflows/draft'
import { buildDrafterInput } from '../lib/drafting'
import { BIZDEV_WORKFLOW_FUNCTIONS } from '../lib/workflowFunctions'

type Activity = { activityType: string; config: { functionName?: string; agentId?: string } }
type Seed = typeof scoutWorkflow

function activitiesOf(seed: Seed): Activity[] {
  const steps = seed.definition.steps as Array<{ activities?: Activity[] }>
  const transitions = seed.definition.transitions as Array<{ activities?: Activity[] }>
  return [...steps.flatMap((step) => step.activities ?? []), ...transitions.flatMap((transition) => transition.activities ?? [])]
}

describe('bizdev process workflow definitions', () => {
  it.each([
    ['scout', scoutWorkflow],
    ['research', researchWorkflow],
    ['draft', draftWorkflow],
  ])('%s passes the workflows definition schema', (_name, seed) => {
    const parsed = workflowDefinitionDataSchema.safeParse(seed.definition)
    expect(parsed.success ? [] : parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`)).toEqual([])
  })

  it('only calls registered bizdev workflow functions', () => {
    const registered = new Set(BIZDEV_WORKFLOW_FUNCTIONS.map((entry) => entry.name))
    for (const seed of [scoutWorkflow, researchWorkflow, draftWorkflow]) {
      for (const activity of activitiesOf(seed)) {
        if (activity.activityType === 'EXECUTE_FUNCTION') expect(registered.has(activity.config.functionName ?? '')).toBe(true)
      }
    }
  })

  it('every transition points at a declared step and every step except END has a way out', () => {
    for (const seed of [scoutWorkflow, researchWorkflow, draftWorkflow]) {
      const steps = seed.definition.steps as Array<{ stepId: string; stepType: string }>
      const transitions = seed.definition.transitions as Array<{ fromStepId: string; toStepId: string }>
      const ids = new Set(steps.map((step) => step.stepId))
      for (const transition of transitions) {
        expect(ids.has(transition.fromStepId)).toBe(true)
        expect(ids.has(transition.toStepId)).toBe(true)
      }
      for (const step of steps.filter((entry) => entry.stepType !== 'END')) {
        expect(transitions.some((transition) => transition.fromStepId === step.stepId)).toBe(true)
      }
    }
  })

  it('passes the whole drafter input to the agent', () => {
    const input = buildDrafterInput({
      prospectId: 'p',
      personName: null,
      seatTitle: null,
      companyName: null,
      warmthLevel: null,
      nextAction: 'dm',
      channel: 'linkedin_dm',
      hook: { id: 'h', title: 't', caseSummary: null, publishedCaseUrl: null, messageTemplate: null, figures: [] },
      matchReason: '',
      facts: [],
    })
    expect([...DRAFTER_INPUT_KEYS].sort()).toEqual(Object.keys(input).sort())
  })
})
