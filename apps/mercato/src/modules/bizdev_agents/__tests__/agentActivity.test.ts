import {
  EMPTY_AGENT_ACTIVITY,
  applyAgentActionEvent,
  applyWebSearchProgressEvent,
  buildActivityStages,
  classifyTool,
  formatElapsed,
  parseAgentActionEvent,
  parseWebSearchProgressEvent,
  readResearchSummary,
  readScoutSummary,
} from '../lib/agentActivity'

describe('agent activity feed', () => {
  it('parses a workflows.agent.action payload with tools and labels', () => {
    const parsed = parseAgentActionEvent({
      id: 'wf-1',
      instanceId: 'wf-1',
      stepIndex: 2,
      name: 'agent_orchestrator__web_search, agent_orchestrator__web_fetch',
      tools: ['agent_orchestrator__web_search', 'agent_orchestrator__web_fetch'],
      labels: ['3PL companies Germany', 'https://www.dachser.com/en'],
    })
    expect(parsed).toEqual({
      instanceId: 'wf-1',
      stepIndex: 2,
      tools: ['agent_orchestrator__web_search', 'agent_orchestrator__web_fetch'],
      labels: ['3PL companies Germany', 'https://www.dachser.com/en'],
    })
  })

  it('falls back to the comma-joined name when an older runner sends no tools array', () => {
    const parsed = parseAgentActionEvent({ instanceId: 'wf-1', stepIndex: 0, name: 'web_search, web_fetch' })
    expect(parsed?.tools).toEqual(['web_search', 'web_fetch'])
    expect(parsed?.labels).toEqual([])
  })

  it('rejects payloads without an instance or step index', () => {
    expect(parseAgentActionEvent({ stepIndex: 1 })).toBeNull()
    expect(parseAgentActionEvent({ instanceId: 'wf-1' })).toBeNull()
    expect(parseAgentActionEvent(null)).toBeNull()
  })

  it('classifies sanitized and dotted tool ids', () => {
    expect(classifyTool('agent_orchestrator__web_search')).toBe('search')
    expect(classifyTool('agent_orchestrator.web_fetch')).toBe('fetch')
    expect(classifyTool('prospects__list_companies')).toBe('tool')
  })

  it('records searches, fetches and reasoning steps once per step index', () => {
    const event = { instanceId: 'wf-1', stepIndex: 0, tools: ['web_search', 'web_fetch'], labels: ['3PL Poland', 'https://raben-group.com'] }
    const once = applyAgentActionEvent(EMPTY_AGENT_ACTIVITY, event)
    const twice = applyAgentActionEvent(once, event)
    expect(twice).toBe(once)
    expect(once.searches).toBe(1)
    expect(once.fetches).toBe(1)
    expect(once.modelSteps).toBe(1)
    expect(once.entries.map((entry) => entry.kind)).toEqual(['search', 'fetch'])
    const thinking = applyAgentActionEvent(once, { instanceId: 'wf-1', stepIndex: 1, tools: [], labels: [] })
    expect(thinking.entries[thinking.entries.length - 1].kind).toBe('thinking')
    expect(thinking.modelSteps).toBe(2)
  })

  it('shows a running search from web-search progress and completes it from the agent step', () => {
    const started = parseWebSearchProgressEvent({ query: 'freight forwarding Austria', event: 'started', adapterId: null })
    expect(started).not.toBeNull()
    const running = applyWebSearchProgressEvent(EMPTY_AGENT_ACTIVITY, started!)
    expect(running.entries[0]).toMatchObject({ kind: 'search', status: 'running', label: 'freight forwarding Austria' })
    const withResults = applyWebSearchProgressEvent(running, {
      organizationId: null,
      query: 'freight forwarding Austria',
      event: 'ok',
      adapterId: 'model-native',
      resultCount: 6,
    })
    expect(withResults.entries[0]).toMatchObject({ status: 'running', resultCount: 6 })
    const finished = applyAgentActionEvent(withResults, {
      instanceId: 'wf-1',
      stepIndex: 0,
      tools: ['agent_orchestrator__web_search'],
      labels: ['Freight forwarding Austria'],
    })
    expect(finished.entries).toHaveLength(1)
    expect(finished.entries[0]).toMatchObject({ status: 'done', resultCount: 6 })
  })

  it('caps the feed length', () => {
    let state = EMPTY_AGENT_ACTIVITY
    for (let index = 0; index < 30; index += 1) {
      state = applyAgentActionEvent(state, { instanceId: 'wf-1', stepIndex: index, tools: ['web_search'], labels: [`query ${index}`] })
    }
    expect(state.entries.length).toBeLessThanOrEqual(14)
    expect(state.entries[state.entries.length - 1].label).toBe('query 29')
    expect(state.searches).toBe(30)
  })

  it('formats elapsed time and reads the scout summary', () => {
    expect(formatElapsed(9_400)).toBe('9s')
    expect(formatElapsed(125_000)).toBe('2m 05s')
    expect(readScoutSummary({ found: 9, added: 7, alreadyKnown: 1, dropped: 1, failed: 0 })).toEqual({
      found: 9,
      added: 7,
      alreadyKnown: 1,
      dropped: 1,
      failed: 0,
    })
    expect(readScoutSummary(null)).toBeNull()
    expect(readScoutSummary({ note: 'x' })).toBeNull()
  })
})

describe('agent activity stages', () => {
  const states = (run: { status: string; lastProcess: string; lastStep: string }) =>
    buildActivityStages(run).map((stage) => `${stage.id}:${stage.state}`)

  it('labels scout stages and marks the live-web stage active while running', () => {
    const stages = buildActivityStages({ status: 'running', lastProcess: 'scout', lastStep: 'scouting' })
    expect(stages.map((stage) => stage.fallback)).toEqual(['Started', 'Searching the live web', 'Companies added'])
    expect(stages.map((stage) => stage.state)).toEqual(['done', 'active', 'pending'])
  })

  it('labels research stages and completes them when done', () => {
    const stages = buildActivityStages({ status: 'done', lastProcess: 'research', lastStep: 'researched' })
    expect(stages.map((stage) => stage.fallback)).toEqual(['Started', 'Reading sources', 'Facts & champion saved'])
    expect(stages.every((stage) => stage.state === 'done')).toBe(true)
  })

  it('follows the draft step from matching to drafting', () => {
    expect(states({ status: 'running', lastProcess: 'draft', lastStep: 'matching' })).toEqual(['matching:active', 'working:pending', 'saved:pending'])
    expect(states({ status: 'running', lastProcess: 'draft', lastStep: 'repairing' })).toEqual(['matching:done', 'working:active', 'saved:pending'])
    expect(states({ status: 'draft_failed', lastProcess: 'draft', lastStep: 'drafting' })).toEqual(['matching:done', 'working:error', 'saved:pending'])
  })

  it('marks the first stage active while queued and leaves the last stage open for no_hook', () => {
    expect(states({ status: 'queued', lastProcess: 'scout', lastStep: 'queued' })).toEqual(['started:active', 'working:pending', 'saved:pending'])
    expect(states({ status: 'no_hook', lastProcess: 'draft', lastStep: 'no_hook' })).toEqual(['matching:done', 'working:done', 'saved:pending'])
  })

  it('reads the research persist summary from run details', () => {
    expect(readResearchSummary({ facts: 6, confirmed: 4, likely: 2, seats: 3, dropped: 1, failed: 0 })).toEqual({
      facts: 6,
      confirmed: 4,
      likely: 2,
      seats: 3,
      dropped: 1,
      failed: 0,
    })
    expect(readResearchSummary({ added: 3 })).toBeNull()
    expect(readResearchSummary(null)).toBeNull()
  })
})
