import type { WorkflowDefinitionData } from '@open-mercato/core/modules/workflows/data/entities'

export type BizdevWorkflowSeed = {
  workflowId: string
  workflowName: string
  description: string
  metadata: { category: string; tags: string[]; icon: string }
  definition: WorkflowDefinitionData
}

export const AGENT_RETRY_POLICY = { maxAttempts: 1, initialIntervalMs: 2000, backoffCoefficient: 2, maxIntervalMs: 10000 }

export function functionActivity(activityId: string, functionName: string, args: Record<string, unknown>) {
  return {
    activityId,
    activityName: activityId,
    activityType: 'EXECUTE_FUNCTION',
    config: { functionName, args },
  }
}

export function spreadInput(sourcePath: string, keys: readonly string[]): Record<string, string> {
  return Object.fromEntries(keys.map((key) => [key, `{{${sourcePath}.${key}}}`]))
}

export function invokeAgentActivity(
  activityId: string,
  agentId: string,
  input: Record<string, unknown>,
  outputKey: string,
  subject?: Record<string, string>,
) {
  return {
    activityId,
    activityName: activityId,
    activityType: 'INVOKE_AGENT',
    retryPolicy: AGENT_RETRY_POLICY,
    config: {
      agentId,
      input,
      onResult: { alwaysAsk: true },
      outputMapping: { [outputKey]: 'data' },
      ...(subject ? { subject } : {}),
    },
  }
}

export function autoTransition(
  transitionId: string,
  fromStepId: string,
  toStepId: string,
  options: {
    name?: string
    priority?: number
    kind?: 'normal' | 'error' | 'outcome'
    outcomeKind?: string
    condition?: { field: string; operator: string; value: unknown }
    activities?: unknown[]
  } = {},
) {
  return {
    transitionId,
    transitionName: options.name ?? transitionId,
    fromStepId,
    toStepId,
    trigger: 'auto',
    priority: options.priority ?? 100,
    ...(options.kind ? { kind: options.kind } : {}),
    ...(options.outcomeKind ? { outcomeKind: options.outcomeKind } : {}),
    ...(options.condition ? { condition: options.condition } : {}),
    ...(options.activities ? { activities: options.activities } : {}),
  }
}

export function failureTransition(transitionId: string, fromStepId: string, process: string, subjectExpression: string, step: string) {
  return autoTransition(transitionId, fromStepId, 'failed', {
    name: 'Failed',
    priority: 0,
    kind: 'error',
    activities: [functionActivity(`${transitionId}_record`, 'bizdev_agents.record_failure', { process, subjectId: subjectExpression, step })],
  })
}

export function agentErrorTransitions(fromStepId: string, process: string, subjectExpression: string) {
  return [
    autoTransition(`t_${fromStepId}_agent_error`, fromStepId, 'failed', {
      name: 'Agent failed',
      priority: 80,
      kind: 'outcome',
      outcomeKind: 'error',
      activities: [
        functionActivity(`${fromStepId}_agent_error_record`, 'bizdev_agents.record_failure', {
          process,
          subjectId: subjectExpression,
          step: fromStepId,
        }),
      ],
    }),
    autoTransition(`t_${fromStepId}_agent_blocked`, fromStepId, 'failed', {
      name: 'Guardrail blocked',
      priority: 70,
      kind: 'outcome',
      outcomeKind: 'guardrailBlocked',
      activities: [
        functionActivity(`${fromStepId}_agent_blocked_record`, 'bizdev_agents.record_failure', {
          process,
          subjectId: subjectExpression,
          step: fromStepId,
        }),
      ],
    }),
  ]
}

export const FAILED_STEP = {
  stepId: 'failed',
  stepName: 'Failed',
  stepType: 'AUTOMATED',
  description: 'The failure is recorded on the pipeline projection with its message; the work list shows Retry.',
}

export const END_STEP = { stepId: 'end', stepName: 'Done', stepType: 'END' }
