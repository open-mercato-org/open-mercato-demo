import { buildStepperModel, type HistoryLike } from '../components/pipelineModel'

const agent = (commandId: string, agentId: string): HistoryLike => ({
  commandId,
  actorKind: 'agent',
  actorName: 'Agent',
  agentId,
  onBehalfOfName: 'Mia Novak',
  executionState: 'done',
})
const person = (commandId: string, name: string): HistoryLike => ({ commandId, actorKind: 'person', actorName: name, agentId: null, onBehalfOfName: null, executionState: 'done' })

describe('pipeline stepper model', () => {
  it('labels agent and person steps and marks the next open step current', () => {
    const steps = buildStepperModel({
      history: [
        agent('prospects.company.add', 'bizdev_agents.company_scout'),
        agent('prospects.fact.record', 'bizdev_agents.company_researcher'),
        agent('outreach.draft.create', 'bizdev_agents.message_drafter'),
      ],
      companyRun: { subjectKind: 'company', lastProcess: 'research', lastStep: 'researched', status: 'done', errorMessage: null, matchReason: null },
      prospectRun: {
        subjectKind: 'prospect',
        lastProcess: 'draft',
        lastStep: 'draft_ready',
        status: 'done',
        errorMessage: null,
        matchReason: { summary: 'industry ✓' },
      },
      prospect: { band: 'hot', outreachState: 'active' },
    })
    const byKey = Object.fromEntries(steps.map((step) => [step.key, step]))
    expect(byKey.company_in.actor).toEqual(expect.objectContaining({ kind: 'agent', agentId: 'bizdev_agents.company_scout', onBehalfOfName: 'Mia Novak' }))
    expect(byKey.research.state).toBe('done')
    expect(byKey.scoring.state).toBe('done')
    expect(byKey.hook_match).toEqual(expect.objectContaining({ state: 'done', note: 'industry ✓' }))
    expect(byKey.draft.state).toBe('done')
    expect(byKey.approval.state).toBe('current')
    expect(byKey.log_convert.state).toBe('pending')
  })

  it('blocks the hook match when no hook fits and shows the person who approved', () => {
    const steps = buildStepperModel({
      history: [person('outreach.draft.approve', 'Alex Reed')],
      companyRun: null,
      prospectRun: { subjectKind: 'prospect', lastProcess: 'draft', lastStep: 'no_hook', status: 'no_hook', errorMessage: null, matchReason: { summary: 'country ✗' } },
      prospect: { band: 'warm', outreachState: 'active' },
    })
    const byKey = Object.fromEntries(steps.map((step) => [step.key, step]))
    expect(byKey.hook_match).toEqual(expect.objectContaining({ state: 'blocked', note: 'country ✗' }))
    expect(byKey.approval.actor).toEqual(expect.objectContaining({ kind: 'person', name: 'Alex Reed' }))
  })

  it('shows research in progress and research failures', () => {
    const running = buildStepperModel({
      history: [],
      companyRun: { subjectKind: 'company', lastProcess: 'research', lastStep: 'researching', status: 'running', errorMessage: null, matchReason: null },
      prospectRun: null,
      prospect: null,
    })
    expect(running.find((step) => step.key === 'research')?.state).toBe('current')
    const failed = buildStepperModel({
      history: [],
      companyRun: { subjectKind: 'company', lastProcess: 'research', lastStep: 'researching', status: 'failed', errorMessage: 'timeout', matchReason: null },
      prospectRun: null,
      prospect: null,
    })
    expect(failed.find((step) => step.key === 'research')).toEqual(expect.objectContaining({ state: 'blocked', note: 'timeout' }))
  })
})
