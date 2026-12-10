import { resolveNextStep } from '../widgets/injection/claim-insight/helpers'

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
