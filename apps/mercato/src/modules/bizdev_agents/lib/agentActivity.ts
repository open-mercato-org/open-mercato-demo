export const AGENT_ACTION_EVENT_ID = 'workflows.agent.action'
export const WEB_SEARCH_PROGRESS_EVENT_ID = 'agent_orchestrator.web_search.progress'

const MAX_ENTRIES = 14
const MAX_LABEL_LENGTH = 120

export type AgentActivityEntryKind = 'search' | 'fetch' | 'tool' | 'thinking'
export type AgentActivityEntryStatus = 'running' | 'done' | 'error'

export type AgentActivityEntry = {
  key: string
  kind: AgentActivityEntryKind
  tool: string | null
  label: string | null
  status: AgentActivityEntryStatus
  resultCount: number | null
}

export type AgentActivityState = {
  entries: AgentActivityEntry[]
  modelSteps: number
  searches: number
  fetches: number
  seenSteps: number[]
}

export const EMPTY_AGENT_ACTIVITY: AgentActivityState = { entries: [], modelSteps: 0, searches: 0, fetches: 0, seenSteps: [] }

export type AgentActionEvent = {
  instanceId: string
  stepIndex: number
  tools: string[]
  labels: Array<string | null>
}

export type WebSearchProgressEvent = {
  organizationId: string | null
  query: string
  event: string
  adapterId: string | null
  resultCount: number | null
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function readNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function clip(value: string | null): string | null {
  if (!value) return null
  return value.length > MAX_LABEL_LENGTH ? `${value.slice(0, MAX_LABEL_LENGTH - 1)}…` : value
}

export function normalizeToolName(tool: string): string {
  const parts = tool.split(/__|\./)
  return parts[parts.length - 1] || tool
}

export function classifyTool(tool: string): AgentActivityEntryKind {
  const name = normalizeToolName(tool)
  if (name === 'web_search') return 'search'
  if (name === 'web_fetch') return 'fetch'
  return 'tool'
}

export function parseAgentActionEvent(payload: unknown): AgentActionEvent | null {
  if (!payload || typeof payload !== 'object') return null
  const record = payload as Record<string, unknown>
  const instanceId = readString(record.instanceId) ?? readString(record.id)
  const stepIndex = readNumber(record.stepIndex)
  if (!instanceId || stepIndex === null) return null
  const tools = Array.isArray(record.tools)
    ? record.tools.filter((tool): tool is string => typeof tool === 'string')
    : (readString(record.name) ?? '').split(',').map((tool) => tool.trim()).filter((tool) => tool.length > 0)
  const labels = Array.isArray(record.labels) ? record.labels.map((label) => clip(readString(label))) : []
  return { instanceId, stepIndex, tools, labels }
}

export function parseWebSearchProgressEvent(payload: unknown): WebSearchProgressEvent | null {
  if (!payload || typeof payload !== 'object') return null
  const record = payload as Record<string, unknown>
  const query = clip(readString(record.query))
  const event = readString(record.event)
  if (!query || !event) return null
  return {
    organizationId: readString(record.organizationId),
    query,
    event,
    adapterId: readString(record.adapterId),
    resultCount: readNumber(record.resultCount),
  }
}

function pushEntry(entries: AgentActivityEntry[], entry: AgentActivityEntry): AgentActivityEntry[] {
  const next = [...entries, entry]
  return next.length > MAX_ENTRIES ? next.slice(next.length - MAX_ENTRIES) : next
}

function searchKey(query: string): string {
  return `search:${query.trim().toLowerCase()}`
}

export function applyAgentActionEvent(state: AgentActivityState, event: AgentActionEvent): AgentActivityState {
  if (state.seenSteps.includes(event.stepIndex)) return state
  let entries = state.entries
  let searches = state.searches
  let fetches = state.fetches
  if (event.tools.length === 0) {
    entries = pushEntry(entries, {
      key: `thinking:${event.stepIndex}`,
      kind: 'thinking',
      tool: null,
      label: null,
      status: 'done',
      resultCount: null,
    })
  }
  event.tools.forEach((tool, index) => {
    const kind = classifyTool(tool)
    const label = event.labels[index] ?? null
    if (kind === 'search') searches += 1
    if (kind === 'fetch') fetches += 1
    const key = kind === 'search' && label ? searchKey(label) : `${kind}:${event.stepIndex}:${index}`
    const existing = entries.findIndex((entry) => entry.key === key)
    if (existing >= 0) {
      entries = entries.map((entry, position) => (position === existing ? { ...entry, status: entry.status === 'error' ? 'error' : 'done' } : entry))
      return
    }
    entries = pushEntry(entries, { key, kind, tool: normalizeToolName(tool), label, status: 'done', resultCount: null })
  })
  return {
    entries,
    modelSteps: state.modelSteps + 1,
    searches,
    fetches,
    seenSteps: [...state.seenSteps, event.stepIndex],
  }
}

const SEARCH_DONE_EVENTS = new Set(['completed', 'ok', 'cached'])
const SEARCH_FAILED_EVENTS = new Set(['error', 'timeout', 'unavailable', 'blocked'])

export function applyWebSearchProgressEvent(state: AgentActivityState, event: WebSearchProgressEvent): AgentActivityState {
  const key = searchKey(event.query)
  const existing = state.entries.find((entry) => entry.key === key)
  if (!existing) {
    if (SEARCH_FAILED_EVENTS.has(event.event) && event.adapterId) return state
    const status: AgentActivityEntryStatus = SEARCH_DONE_EVENTS.has(event.event) && !event.adapterId ? 'done' : 'running'
    return {
      ...state,
      entries: pushEntry(state.entries, { key, kind: 'search', tool: 'web_search', label: event.query, status, resultCount: event.resultCount }),
    }
  }
  const isEngineLevel = !event.adapterId
  let status = existing.status
  if (isEngineLevel && SEARCH_DONE_EVENTS.has(event.event)) status = 'done'
  if (isEngineLevel && SEARCH_FAILED_EVENTS.has(event.event) && existing.status === 'running') status = 'error'
  const resultCount = event.resultCount ?? existing.resultCount
  if (status === existing.status && resultCount === existing.resultCount) return state
  return {
    ...state,
    entries: state.entries.map((entry) => (entry.key === key ? { ...entry, status, resultCount } : entry)),
  }
}

export function formatElapsed(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return minutes > 0 ? `${minutes}m ${String(seconds).padStart(2, '0')}s` : `${seconds}s`
}

export function readScoutSummary(details: Record<string, unknown> | null | undefined): {
  found: number
  added: number
  alreadyKnown: number
  dropped: number
  failed: number
} | null {
  if (!details) return null
  const added = readNumber(details.added)
  if (added === null) return null
  return {
    found: readNumber(details.found) ?? added,
    added,
    alreadyKnown: readNumber(details.alreadyKnown) ?? 0,
    dropped: readNumber(details.dropped) ?? 0,
    failed: readNumber(details.failed) ?? 0,
  }
}

export function readResearchSummary(details: Record<string, unknown> | null | undefined): {
  facts: number
  confirmed: number
  likely: number
  seats: number
  dropped: number
  failed: number
} | null {
  if (!details) return null
  const facts = readNumber(details.facts)
  if (facts === null) return null
  return {
    facts,
    confirmed: readNumber(details.confirmed) ?? 0,
    likely: readNumber(details.likely) ?? 0,
    seats: readNumber(details.seats) ?? 0,
    dropped: readNumber(details.dropped) ?? 0,
    failed: readNumber(details.failed) ?? 0,
  }
}

export type ActivityProcess = 'scout' | 'research' | 'draft'
export type ActivityStageState = 'done' | 'active' | 'pending' | 'error'
export type ActivityStage = { id: string; labelKey: string; fallback: string; state: ActivityStageState }

type StageLabel = { id: string; labelKey: string; fallback: string }

const STAGE_LABELS: Record<ActivityProcess, StageLabel[]> = {
  scout: [
    { id: 'started', labelKey: 'bizdev_agents.activity.stage.started', fallback: 'Started' },
    { id: 'working', labelKey: 'bizdev_agents.activity.stage.working', fallback: 'Searching the live web' },
    { id: 'saved', labelKey: 'bizdev_agents.activity.stage.saved', fallback: 'Companies added' },
  ],
  research: [
    { id: 'started', labelKey: 'bizdev_agents.activity.stage.started', fallback: 'Started' },
    { id: 'working', labelKey: 'bizdev_agents.activity.stage.reading', fallback: 'Reading sources' },
    { id: 'saved', labelKey: 'bizdev_agents.activity.stage.researchSaved', fallback: 'Facts & champion saved' },
  ],
  draft: [
    { id: 'matching', labelKey: 'bizdev_agents.activity.stage.matching', fallback: 'Matching hook' },
    { id: 'working', labelKey: 'bizdev_agents.activity.stage.drafting', fallback: 'Drafting' },
    { id: 'saved', labelKey: 'bizdev_agents.activity.stage.draftReady', fallback: 'Ready for approval' },
  ],
}

export function toActivityProcess(value: string | null | undefined): ActivityProcess {
  return value === 'research' || value === 'draft' ? value : 'scout'
}

export function isRunActive(status: string): boolean {
  return status === 'queued' || status === 'running'
}

export function isRunFailed(status: string): boolean {
  return status === 'failed' || status === 'draft_failed'
}

function activePhase(process: ActivityProcess, status: string, lastStep: string): number {
  if (status === 'queued') return 0
  if (process === 'draft') return lastStep === 'matching' ? 0 : 1
  return 1
}

export function buildActivityStages(run: { status: string; lastProcess: string; lastStep: string }): ActivityStage[] {
  const process = toActivityProcess(run.lastProcess)
  const labels = STAGE_LABELS[process]
  const phase = activePhase(process, run.status, run.lastStep)
  const running = isRunActive(run.status)
  const failed = isRunFailed(run.status)
  return labels.map((label, index) => {
    let state: ActivityStageState
    if (running || failed) {
      state = index < phase ? 'done' : index === phase ? (failed ? 'error' : 'active') : 'pending'
    } else if (run.status === 'done') {
      state = 'done'
    } else {
      state = index < labels.length - 1 ? 'done' : 'pending'
    }
    return { ...label, state }
  })
}
