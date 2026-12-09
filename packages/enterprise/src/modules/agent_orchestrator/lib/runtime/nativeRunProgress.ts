import type { NativeStepRecord } from './nativeTraceCapture'

export type NativeRunProgressScope = {
  runId: string
  agentId: string
  tenantId: string
  organizationId: string
  workflowInstanceId: string | null
  stepId: string | null
}

export type NativeRunProgressPayload = {
  id: string
  runId: string
  agentId: string
  tenantId: string
  organizationId: string
  workflowInstanceId: string | null
  stepId: string | null
  sequence: number
  callId: string
  tool: string
  phase: 'started' | 'finished'
  status: 'running' | 'ok' | 'error'
  label: string | null
  kind: 'run' | 'tool' | 'model_step'
  stepIndex: number | null
  modelId: string | null
  inputTokens: number | null
  outputTokens: number | null
  durationMs: number | null
}

const LABEL_MAX_LENGTH = 120

/**
 * Short human label for a tool call: the search query, fetched URL or the
 * document/playbook the call addressed. Only a single string field is read, so
 * argument objects never travel over the SSE bridge (4KB frame cap).
 */
export function deriveNativeProgressLabel(args: unknown): string | null {
  if (!args || typeof args !== 'object') return null
  const record = args as Record<string, unknown>
  const candidate = record.query ?? record.url ?? record.q ?? record.playbookCode ?? record.code
  if (typeof candidate !== 'string' || candidate.length === 0) return null
  return candidate.length > LABEL_MAX_LENGTH ? `${candidate.slice(0, LABEL_MAX_LENGTH - 1)}…` : candidate
}

function baseFields(scope: NativeRunProgressScope) {
  return {
    id: scope.runId,
    runId: scope.runId,
    agentId: scope.agentId,
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    workflowInstanceId: scope.workflowInstanceId,
    stepId: scope.stepId,
  }
}

export function buildNativeRunStartedProgress(scope: NativeRunProgressScope, sequence: number): NativeRunProgressPayload {
  return {
    ...baseFields(scope),
    sequence,
    callId: `${scope.runId}:run`,
    tool: 'run',
    phase: 'started',
    status: 'running',
    label: null,
    kind: 'run',
    stepIndex: null,
    modelId: null,
    inputTokens: null,
    outputTokens: null,
    durationMs: null,
  }
}

/**
 * Maps one finished AI SDK step to progress payloads: one `tool` entry per tool
 * call the model made in that step, then one `model_step` entry carrying the
 * step's model and token usage. Same event shape as the OpenCode runner's
 * per-tool-call progress, with additive fields.
 */
export function buildNativeStepProgress(
  scope: NativeRunProgressScope,
  record: NativeStepRecord,
  stepIndex: number,
  firstSequence: number,
): NativeRunProgressPayload[] {
  const payloads: NativeRunProgressPayload[] = record.toolCalls.map((toolCall, toolIndex) => ({
    ...baseFields(scope),
    sequence: firstSequence + toolIndex,
    callId: `${scope.runId}:${stepIndex}:${toolIndex}`,
    tool: toolCall.toolName,
    phase: 'finished',
    status: toolCall.error ? 'error' : 'ok',
    label: deriveNativeProgressLabel(toolCall.args),
    kind: 'tool',
    stepIndex,
    modelId: record.modelId || null,
    inputTokens: null,
    outputTokens: null,
    durationMs: Number.isFinite(toolCall.durationMs) ? toolCall.durationMs : null,
  }))
  payloads.push({
    ...baseFields(scope),
    sequence: firstSequence + payloads.length,
    callId: `${scope.runId}:${stepIndex}`,
    tool: 'model',
    phase: 'finished',
    status: 'ok',
    label: record.finishReason || null,
    kind: 'model_step',
    stepIndex,
    modelId: record.modelId || null,
    inputTokens: record.usage.inputTokens,
    outputTokens: record.usage.outputTokens,
    durationMs: null,
  })
  return payloads
}
