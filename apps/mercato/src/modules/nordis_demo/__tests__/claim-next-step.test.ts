import { milestoneStates, resolveNextStep } from '../widgets/injection/claim-insight/helpers'

function insight(currentStepId: string, status: string, replyStatus: 'pending' | 'approved' | 'rejected' | null = null) {
  return { workflow: { instanceId: 'i', status, currentStepId }, replyStatus }
}

describe('claim panel next step', () => {
  it('shows the agents at work while an agent step is paused waiting for the agent', () => {
    expect(resolveNextStep(insight('communicate', 'PAUSED')).kind).toBe('agents')
  })

  it('asks for the reply approval once the drafted reply is pending', () => {
    expect(resolveNextStep(insight('communicate', 'PAUSED', 'pending')).kind).toBe('reply_approval')
  })

  it('keeps the reviewer steps and falls back to a person for other paused steps', () => {
    expect(resolveNextStep(insight('advisor_review', 'PAUSED')).kind).toBe('advisor')
    expect(resolveNextStep(insight('unknown_step', 'PAUSED')).kind).toBe('person')
  })
})

describe('claim panel milestones', () => {
  const milestones = [
    { key: 'intake', label: 'Intake', order: 1, reached: true, reachedAt: null },
    { key: 'communication', label: 'Communication', order: 2, reached: false, reachedAt: null },
  ]

  it('spins the current step while an agent works', () => {
    expect(milestoneStates({ milestones, ...insight('communicate', 'PAUSED') })).toEqual(['reached', 'current'])
  })

  it('marks the current step as waiting when a person has to act', () => {
    expect(milestoneStates({ milestones, ...insight('communicate', 'PAUSED', 'pending') })).toEqual(['reached', 'waiting'])
    expect(milestoneStates({ milestones, ...insight('advisor_review', 'PAUSED') })).toEqual(['reached', 'waiting'])
  })
})
