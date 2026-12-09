import {
  buildNativeRunStartedProgress,
  buildNativeStepProgress,
  deriveNativeProgressLabel,
  type NativeRunProgressScope,
} from '../lib/runtime/nativeRunProgress'
import type { NativeStepRecord } from '../lib/runtime/nativeTraceCapture'

const scope: NativeRunProgressScope = {
  runId: 'run-1',
  agentId: 'legal_review.nda_reviewer',
  tenantId: 'tenant-1',
  organizationId: 'org-1',
  workflowInstanceId: 'wf-1',
  stepId: 'ai_review',
}

function stepRecord(overrides: Partial<NativeStepRecord> = {}): NativeStepRecord {
  return {
    modelId: 'gpt-test',
    finishReason: 'tool-calls',
    usage: { inputTokens: 1200, outputTokens: 80 },
    toolCalls: [],
    endedAtMs: 1000,
    ...overrides,
  }
}

describe('native run progress', () => {
  it('builds the run started event scoped to the workflow invocation', () => {
    const payload = buildNativeRunStartedProgress(scope, 0)
    expect(payload).toMatchObject({
      id: 'run-1',
      runId: 'run-1',
      organizationId: 'org-1',
      workflowInstanceId: 'wf-1',
      stepId: 'ai_review',
      kind: 'run',
      phase: 'started',
      status: 'running',
      sequence: 0,
    })
  })

  it('emits one tool entry per tool call followed by the model step', () => {
    const payloads = buildNativeStepProgress(
      scope,
      stepRecord({
        toolCalls: [
          { toolName: 'documents.get_document_for_review', args: { documentId: 'doc-1' }, result: {}, durationMs: 40 },
          {
            toolName: 'documents.get_review_playbook',
            args: { playbookCode: 'nda' },
            result: null,
            error: { code: 'not_found', message: 'missing' },
            durationMs: 12,
          },
        ],
      }),
      2,
      5,
    )
    expect(payloads.map((entry) => [entry.kind, entry.tool, entry.status, entry.sequence])).toEqual([
      ['tool', 'documents.get_document_for_review', 'ok', 5],
      ['tool', 'documents.get_review_playbook', 'error', 6],
      ['model_step', 'model', 'ok', 7],
    ])
    expect(payloads[1].label).toBe('nda')
    expect(payloads[0].label).toBeNull()
    expect(payloads[2]).toMatchObject({ stepIndex: 2, modelId: 'gpt-test', inputTokens: 1200, outputTokens: 80 })
    expect(new Set(payloads.map((entry) => entry.callId)).size).toBe(3)
  })

  it('emits only the model step when the model called no tool', () => {
    const payloads = buildNativeStepProgress(scope, stepRecord({ finishReason: 'stop' }), 0, 1)
    expect(payloads).toHaveLength(1)
    expect(payloads[0]).toMatchObject({ kind: 'model_step', label: 'stop' })
  })

  it('keeps labels short and never serialises argument objects', () => {
    expect(deriveNativeProgressLabel({ query: 'x'.repeat(300) })?.length).toBe(120)
    expect(deriveNativeProgressLabel({ filters: { a: 1 } })).toBeNull()
    expect(deriveNativeProgressLabel(null)).toBeNull()
  })
})
