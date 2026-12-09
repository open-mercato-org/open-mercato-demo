import {
  EMPTY_REVIEW_ACTIVITY,
  READ_DOCUMENT_TOOL,
  READ_PLAYBOOK_TOOL,
  applyRunProgressEvent,
  buildReviewActivityStages,
  formatElapsed,
  parseRunProgressEvent,
  type ReviewActivityState,
} from '../lib/reviewActivity'

function event(overrides: Record<string, unknown>) {
  const parsed = parseRunProgressEvent({
    runId: 'run-1',
    workflowInstanceId: 'wf-1',
    sequence: 0,
    kind: 'tool',
    tool: READ_DOCUMENT_TOOL,
    status: 'ok',
    ...overrides,
  })
  if (!parsed) throw new Error('[internal] fixture did not parse')
  return parsed
}

function fold(events: ReturnType<typeof event>[]): ReviewActivityState {
  return events.reduce(applyRunProgressEvent, EMPTY_REVIEW_ACTIVITY)
}

function states(activity: ReviewActivityState, phase: 'agent' | 'storing' | 'awaiting_clearance') {
  return Object.fromEntries(buildReviewActivityStages(activity, phase).map((stage) => [stage.id, stage.state]))
}

describe('review activity', () => {
  it('rejects payloads that are not run progress events', () => {
    expect(parseRunProgressEvent(null)).toBeNull()
    expect(parseRunProgressEvent({ runId: 'run-1', tool: 'x' })).toBeNull()
  })

  it('starts on reading the document when only the run started', () => {
    const activity = fold([event({ kind: 'run', tool: 'run', status: 'running' })])
    expect(states(activity, 'agent')).toEqual({
      requested: 'done',
      read_document: 'active',
      read_playbook: 'pending',
      analyse: 'pending',
      store_findings: 'pending',
      await_clearance: 'pending',
    })
  })

  it('moves to clause analysis once both tools finished and sums model usage', () => {
    const activity = fold([
      event({ sequence: 1 }),
      event({ sequence: 2, tool: READ_PLAYBOOK_TOOL, label: 'nda' }),
      event({ sequence: 3, kind: 'model_step', tool: 'model', modelId: 'gpt-x', inputTokens: 1000, outputTokens: 50 }),
      event({ sequence: 4, kind: 'model_step', tool: 'model', inputTokens: 2000, outputTokens: 400 }),
      event({ sequence: 4, kind: 'model_step', tool: 'model', inputTokens: 2000, outputTokens: 400 }),
    ])
    expect(activity).toMatchObject({ modelSteps: 2, inputTokens: 3000, outputTokens: 450, modelId: 'gpt-x' })
    const stages = buildReviewActivityStages(activity, 'agent')
    expect(stages.find((stage) => stage.id === 'read_playbook')?.detail).toBe('nda')
    expect(states(activity, 'agent').analyse).toBe('active')
  })

  it('accepts sanitized tool ids from the model runtime', () => {
    const activity = fold([
      event({ sequence: 1, tool: 'documents__get_review_playbook' }),
      event({ sequence: 2, tool: 'documents__get_document_for_review' }),
    ])
    expect(states(activity, 'agent')).toMatchObject({ read_document: 'done', read_playbook: 'done', analyse: 'active' })
  })

  it('marks a failed tool call and keeps it once a retry succeeds', () => {
    const failed = fold([event({ sequence: 1, status: 'error' })])
    expect(states(failed, 'agent').read_document).toBe('error')
    const retried = applyRunProgressEvent(failed, event({ sequence: 2 }))
    expect(states(retried, 'agent').read_document).toBe('done')
  })

  it('resets when events of a new run arrive', () => {
    const first = fold([event({ sequence: 1 })])
    const next = applyRunProgressEvent(first, event({ runId: 'run-2', sequence: 0, kind: 'run', tool: 'run', status: 'running' }))
    expect(next.runId).toBe('run-2')
    expect(next.toolStatus).toEqual({})
  })

  it('completes the agent stages from the workflow phase alone without live events', () => {
    expect(states(EMPTY_REVIEW_ACTIVITY, 'awaiting_clearance')).toEqual({
      requested: 'done',
      read_document: 'done',
      read_playbook: 'done',
      analyse: 'done',
      store_findings: 'done',
      await_clearance: 'active',
    })
  })

  it('formats elapsed time as minutes and seconds', () => {
    expect(formatElapsed(72_400)).toBe('1:12')
    expect(formatElapsed(-5)).toBe('0:00')
  })
})
