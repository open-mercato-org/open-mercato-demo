export const RUN_PROGRESS_EVENT_ID = 'agent_orchestrator.run.progress'

export const READ_DOCUMENT_TOOL = 'documents.get_document_for_review'
export const READ_PLAYBOOK_TOOL = 'documents.get_review_playbook'

export type ReviewActivityStageId =
  | 'requested'
  | 'read_document'
  | 'read_playbook'
  | 'analyse'
  | 'store_findings'
  | 'await_clearance'

export type ReviewActivityStageState = 'done' | 'active' | 'pending' | 'error'

export type ReviewActivityStage = {
  id: ReviewActivityStageId
  state: ReviewActivityStageState
  detail: string | null
}

export type ReviewRunProgressEvent = {
  runId: string
  workflowInstanceId: string | null
  sequence: number
  kind: 'run' | 'tool' | 'model_step'
  tool: string
  status: 'running' | 'ok' | 'error'
  label: string | null
  stepIndex: number | null
  modelId: string | null
  inputTokens: number | null
  outputTokens: number | null
}

export type ReviewActivityState = {
  runId: string | null
  modelId: string | null
  modelSteps: number
  inputTokens: number
  outputTokens: number
  toolStatus: Record<string, { status: 'ok' | 'error'; label: string | null; calls: number }>
  seenSequences: number[]
}

export const EMPTY_REVIEW_ACTIVITY: ReviewActivityState = {
  runId: null,
  modelId: null,
  modelSteps: 0,
  inputTokens: 0,
  outputTokens: 0,
  toolStatus: {},
  seenSequences: [],
}

/** Tool ids reach the model sanitized (`documents__get_document_for_review`); map them back to registry ids. */
export function normalizeReviewToolId(tool: string): string {
  return tool.includes('.') ? tool : tool.replace('__', '.')
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function readNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** Reads a `run.progress` bridge payload defensively; null when it is not one. */
export function parseRunProgressEvent(payload: unknown): ReviewRunProgressEvent | null {
  if (!payload || typeof payload !== 'object') return null
  const record = payload as Record<string, unknown>
  const runId = readString(record.runId)
  const sequence = readNumber(record.sequence)
  const tool = readString(record.tool)
  if (!runId || sequence === null || !tool) return null
  const kind = record.kind === 'run' || record.kind === 'model_step' ? record.kind : 'tool'
  const status = record.status === 'error' ? 'error' : record.status === 'running' ? 'running' : 'ok'
  return {
    runId,
    workflowInstanceId: readString(record.workflowInstanceId),
    sequence,
    kind,
    tool: normalizeReviewToolId(tool),
    status,
    label: readString(record.label),
    stepIndex: readNumber(record.stepIndex),
    modelId: readString(record.modelId),
    inputTokens: readNumber(record.inputTokens),
    outputTokens: readNumber(record.outputTokens),
  }
}

/**
 * Folds one progress event into the activity state. Events from another run
 * replace the state (a re-run of the same document), duplicates are ignored.
 */
export function applyRunProgressEvent(state: ReviewActivityState, event: ReviewRunProgressEvent): ReviewActivityState {
  const base = state.runId && state.runId !== event.runId ? { ...EMPTY_REVIEW_ACTIVITY } : state
  if (base.seenSequences.includes(event.sequence)) return base
  const next: ReviewActivityState = {
    ...base,
    runId: event.runId,
    modelId: event.modelId ?? base.modelId,
    seenSequences: [...base.seenSequences, event.sequence],
  }
  if (event.kind === 'model_step') {
    next.modelSteps = base.modelSteps + 1
    next.inputTokens = base.inputTokens + (event.inputTokens ?? 0)
    next.outputTokens = base.outputTokens + (event.outputTokens ?? 0)
  }
  if (event.kind === 'tool') {
    const previous = base.toolStatus[event.tool]
    const status = event.status === 'error' ? 'error' : 'ok'
    next.toolStatus = {
      ...base.toolStatus,
      [event.tool]: {
        status: previous?.status === 'ok' ? 'ok' : status,
        label: event.label ?? previous?.label ?? null,
        calls: (previous?.calls ?? 0) + 1,
      },
    }
  }
  return next
}

export type ReviewWorkflowPhase = 'agent' | 'storing' | 'awaiting_clearance'

function toolStage(
  id: ReviewActivityStageId,
  tool: string,
  activity: ReviewActivityState,
  previousDone: boolean,
  phase: ReviewWorkflowPhase,
): ReviewActivityStage {
  const entry = activity.toolStatus[tool]
  if (entry) return { id, state: entry.status === 'error' ? 'error' : 'done', detail: entry.label }
  if (phase !== 'agent') return { id, state: 'done', detail: null }
  return { id, state: previousDone ? 'active' : 'pending', detail: null }
}

/**
 * Builds the visible review timeline from the workflow phase and the live
 * agent activity. Without live events (bridge offline, page opened mid-run)
 * the timeline still advances on the workflow phase alone.
 */
export function buildReviewActivityStages(activity: ReviewActivityState, phase: ReviewWorkflowPhase): ReviewActivityStage[] {
  const readDocument = toolStage('read_document', READ_DOCUMENT_TOOL, activity, true, phase)
  const isSettled = (stage: ReviewActivityStage) => stage.state === 'done' || stage.state === 'error'
  const readPlaybook = toolStage('read_playbook', READ_PLAYBOOK_TOOL, activity, isSettled(readDocument), phase)
  const toolsSettled = isSettled(readDocument) && isSettled(readPlaybook)
  const analyseState: ReviewActivityStageState = phase !== 'agent' ? 'done' : toolsSettled ? 'active' : 'pending'
  return [
    { id: 'requested', state: 'done', detail: null },
    readDocument,
    readPlaybook,
    { id: 'analyse', state: analyseState, detail: null },
    { id: 'store_findings', state: phase === 'storing' ? 'active' : phase === 'awaiting_clearance' ? 'done' : 'pending', detail: null },
    { id: 'await_clearance', state: phase === 'awaiting_clearance' ? 'active' : 'pending', detail: null },
  ]
}

export function formatElapsed(totalMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(totalMs / 1000))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${seconds.toString().padStart(2, '0')}`
}
