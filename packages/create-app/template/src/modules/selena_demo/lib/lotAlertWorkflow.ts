import type { WorkflowDefinitionData } from '@open-mercato/core/modules/workflows/data/entities'
import { SELENA_ROLE_QUALITY_MANAGER } from './constants'
import { SELENA_AGENT_SIGNAL } from './claimHandlingWorkflow'

export const SELENA_LOT_RESEARCHER_AGENT_ID = 'selena_demo.lot_quality_researcher'
export const SELENA_LOT_ACTIONS_AGENT_ID = 'selena_demo.lot_quality_actions'

export const SELENA_LOT_ALERT_TRIGGER_EVENT = 'selena_demo.lot_cluster.detected'

export const SELENA_LOT_ALERT_MILESTONES = [
  { key: 'detection', label: 'Detection', order: 0 },
  { key: 'summary', label: 'Summary', order: 1 },
  { key: 'actions', label: 'Actions', order: 2 },
  { key: 'qa_decision', label: 'QA decision', order: 3 },
  { key: 'execution', label: 'Execution', order: 4 },
] as const

const AGENT_RETRY = { maxAttempts: 2, initialIntervalMs: 3000, backoffCoefficient: 2, maxIntervalMs: 20000 }

const DECISION = { type: 'string', enum: ['approve', 'reject'] }

export const LOT_ALERT_QA_FORM = {
  type: 'object',
  required: ['lotBlock', 'qualitySummary', 'labTask'],
  properties: {
    lotBlock: { ...DECISION, title: 'Lot block (all warehouses)' },
    qualitySummary: { ...DECISION, title: 'Quality summary (PL/EN) on the linked claims' },
    labTask: { ...DECISION, title: 'Lab analysis task' },
    comments: { type: 'string', title: 'Comments' },
  },
}

function updateEntity(activityId: string, activityName: string, commandId: string, input: Record<string, unknown>) {
  return { activityId, activityName, activityType: 'UPDATE_ENTITY', config: { commandId, input } }
}

function invokeAgent(activityId: string, activityName: string, config: Record<string, unknown>) {
  return { activityId, activityName, activityType: 'INVOKE_AGENT', retryPolicy: AGENT_RETRY, config }
}

export function buildLotAlertWorkflowDefinition(): WorkflowDefinitionData {
  return {
    contextSchema: {
      input: {
        fields: [
          { name: 'alertId', type: 'text', label: 'Alert ID', required: true },
          { name: 'lotNumber', type: 'text', label: 'Lot number', required: true },
        ],
      },
    },
    steps: [
      { stepId: 'start', stepName: 'Lot cluster detected', stepType: 'START' },
      {
        stepId: 'detection',
        stepName: 'Detection',
        stepType: 'AUTOMATED',
        milestone: 'detection',
        activities: [
          updateEntity('lot_alert_start', 'detection', 'selena_demo.lot_alert.start', {
            alertId: '{{context.alertId}}',
            lotNumber: '{{context.lotNumber}}',
            workflowInstanceId: '{{workflow.instanceId}}',
          }),
        ],
      },
      {
        stepId: 'summary',
        stepName: 'Summary (Researcher)',
        stepType: 'AUTOMATED',
        milestone: 'summary',
        signalConfig: { signalName: SELENA_AGENT_SIGNAL },
        activities: [
          invokeAgent('invoke_lot_researcher', 'lotResearcher', {
            agentId: SELENA_LOT_RESEARCHER_AGENT_ID,
            input: { alertId: '{{context.alertId}}', lotNumber: '{{context.lotNumber}}' },
            onResult: { alwaysAsk: true },
            outputMapping: { qualityEvidence: 'data' },
          }),
        ],
      },
      {
        stepId: 'actions',
        stepName: 'Proposed actions (Action agent)',
        stepType: 'AUTOMATED',
        milestone: 'actions',
        signalConfig: { signalName: SELENA_AGENT_SIGNAL },
        activities: [
          invokeAgent('invoke_lot_actions', 'lotActions', {
            agentId: SELENA_LOT_ACTIONS_AGENT_ID,
            input: {
              alertId: '{{context.alertId}}',
              lotNumber: '{{context.lotNumber}}',
              evidence: '{{context.qualityEvidence}}',
            },
            onResult: { alwaysAsk: true },
            outputMapping: { lotActions: 'data' },
          }),
        ],
      },
      {
        stepId: 'qa_decision',
        stepName: 'QA decision (each proposal separately)',
        stepType: 'USER_TASK',
        milestone: 'qa_decision',
        userTaskConfig: { assignedToRoles: [SELENA_ROLE_QUALITY_MANAGER], formSchema: LOT_ALERT_QA_FORM },
      },
      {
        stepId: 'execution',
        stepName: 'Execution',
        stepType: 'AUTOMATED',
        milestone: 'execution',
        activities: [
          updateEntity('lot_alert_execute', 'execution', 'selena_demo.lot_alert.execute', {
            alertId: '{{context.alertId}}',
            lotNumber: '{{context.lotNumber}}',
            actions: '{{context.lotActions}}',
            lotBlock: '{{context.lotBlock}}',
            qualitySummary: '{{context.qualitySummary}}',
            labTask: '{{context.labTask}}',
          }),
        ],
      },
      { stepId: 'end', stepName: 'Done', stepType: 'END' },
    ],
    transitions: [
      { transitionId: 't_start', fromStepId: 'start', toStepId: 'detection', trigger: 'auto', priority: 100 },
      { transitionId: 't_detected', fromStepId: 'detection', toStepId: 'summary', trigger: 'auto', priority: 100 },
      {
        transitionId: 't_summarized',
        fromStepId: 'summary',
        toStepId: 'actions',
        trigger: 'auto',
        priority: 100,
      },
      {
        transitionId: 't_actions_proposed',
        fromStepId: 'actions',
        toStepId: 'qa_decision',
        trigger: 'auto',
        priority: 100,
      },
      { transitionId: 't_qa_decided', fromStepId: 'qa_decision', toStepId: 'execution', trigger: 'auto', priority: 100 },
      { transitionId: 't_executed', fromStepId: 'execution', toStepId: 'end', trigger: 'auto', priority: 100 },
    ],
  }
}
