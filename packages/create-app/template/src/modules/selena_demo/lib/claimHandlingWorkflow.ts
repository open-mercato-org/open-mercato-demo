import type { WorkflowDefinitionData } from '@open-mercato/core/modules/workflows/data/entities'
import { SELENA_CLAIM_TASK_ENTITY_TYPE, SELENA_ROLE_QUALITY_MANAGER, SELENA_ROLE_TECHNICAL_ADVISOR } from './constants'
import {
  SELENA_COMMUNICATOR_AGENT_ID,
  SELENA_DECIDER_AGENT_ID,
  SELENA_RESEARCHER_AGENT_ID,
} from './workflowCommands'
import { SELENA_PROPOSED_STATUSES } from '../data/validators'
import { SELENA_AWAIT_QA_STEP_ID, SELENA_LOT_ALERT_SIGNAL } from './lotAlertSignals'

export const SELENA_AGENT_SIGNAL = 'agent_orchestrator.proposal.ready'

export const SELENA_CLAIM_MILESTONES = [
  { key: 'intake', label: 'Intake', order: 0 },
  { key: 'analysis', label: 'Analysis', order: 1 },
  { key: 'proposal', label: 'Proposal', order: 2 },
  { key: 'decision', label: 'Decision', order: 3 },
  { key: 'communication', label: 'Communication', order: 4 },
  { key: 'closure', label: 'Closure', order: 5 },
] as const

export type SelenaClaimMilestoneKey = typeof SELENA_CLAIM_MILESTONES[number]['key']

const AGENT_RETRY = { maxAttempts: 2, initialIntervalMs: 3000, backoffCoefficient: 2, maxIntervalMs: 20000 }

const REVIEW_FORM = {
  type: 'object',
  required: ['approval'],
  properties: {
    approval: { type: 'string', enum: ['approve', 'reject'], title: 'Approval' },
    comments: { type: 'string', title: 'Comments' },
  },
}

const REMEDY_REVIEW_FORM = {
  type: 'object',
  required: ['remedyApproval'],
  properties: {
    remedyApproval: { type: 'string', enum: ['approve', 'reject'], title: 'Remedy approval' },
    comments: { type: 'string', title: 'Comments' },
  },
}

const MANUAL_REVIEW_FORM = {
  type: 'object',
  required: ['approval', 'manualStatus'],
  properties: {
    approval: { type: 'string', enum: ['approve', 'reject'], title: 'Approval' },
    manualStatus: { type: 'string', enum: [...SELENA_PROPOSED_STATUSES], title: 'Status' },
    comments: { type: 'string', title: 'Comments' },
  },
}

function updateEntity(activityId: string, activityName: string, commandId: string, input: Record<string, unknown>) {
  return { activityId, activityName, activityType: 'UPDATE_ENTITY', config: { commandId, input } }
}

function invokeAgent(
  activityId: string,
  activityName: string,
  config: Record<string, unknown>,
) {
  return { activityId, activityName, activityType: 'INVOKE_AGENT', retryPolicy: AGENT_RETRY, config }
}

const CLAIM_PROCESS_SUBJECT = {
  subjectType: 'warranty_claim',
  subjectId: '{{context.claimId}}',
  subjectLabel: '{{context.intake.result.subject.subjectLabel}}',
  valueMinor: '{{context.intake.result.subject.valueMinor}}',
  currency: '{{context.intake.result.subject.currency}}',
  facets: '{{context.intake.result.subject.facets}}',
}

const prepareInput = {
  claimId: '{{context.claimId}}',
}

const gatePrepareInput = {
  claimId: '{{context.claimId}}',
  evidence: '{{context.evidence}}',
}

const deciderInput = {
  claimId: '{{context.claimId}}',
  evidence: '{{context.evidence}}',
  customerSegment: '{{context.prep.result.customerSegment}}',
  lotAlertActive: '{{context.prep.result.lotAlertActive}}',
  forceWrongProposal: '{{context.prep.result.forceWrongProposal}}',
  gateFeedback: '{{context.prep.result.gateFeedback}}',
  temperatureAssessment: '{{context.prep.result.temperatureAssessment}}',
}

function remedyGateActivity() {
  return updateEntity('remedy_gate', 'remedy', 'selena_demo.remedy.gate', {
    claimId: '{{context.claimId}}',
    proposalPayload: '{{context.proposalPayload}}',
    decisionRoute: '{{context.gate.result.route}}',
  })
}

function claimCloseActivity() {
  return updateEntity('claim_close', 'claimClose', 'selena_demo.claim.close', { claimId: '{{context.claimId}}' })
}

function closureCheckActivity() {
  return updateEntity('closure_check', 'closureCheck', 'selena_demo.claim.closure_check', { claimId: '{{context.claimId}}' })
}

export const CLAIM_TASK_BINDINGS = [
  { entityType: SELENA_CLAIM_TASK_ENTITY_TYPE, idPath: '{{context.claimId}}', label: { en: 'Warranty claim', pl: 'Reklamacja' } },
]

export function buildClaimHandlingWorkflowDefinition(): WorkflowDefinitionData {
  return {
    contextSchema: {
      input: {
        fields: [{ name: 'claimId', type: 'text', label: 'Claim ID', required: true }],
      },
    },
    steps: [
      { stepId: 'start', stepName: 'Claim submitted', stepType: 'START' },
      {
        stepId: 'intake',
        stepName: 'Intake',
        stepType: 'AUTOMATED',
        milestone: 'intake',
        activities: [updateEntity('start_review', 'intake', 'selena_demo.claim.start_review', prepareInput)],
      },
      {
        stepId: 'analysis',
        stepName: 'Analysis (Researcher)',
        stepType: 'AUTOMATED',
        milestone: 'analysis',
        signalConfig: { signalName: SELENA_AGENT_SIGNAL },
        activities: [
          invokeAgent('invoke_researcher', 'researcher', {
            agentId: SELENA_RESEARCHER_AGENT_ID,
            subject: CLAIM_PROCESS_SUBJECT,
            input: { claimId: '{{context.claimId}}' },
            onResult: { alwaysAsk: true },
            outputMapping: { evidence: 'data' },
          }),
        ],
      },
      {
        stepId: 'decide',
        stepName: 'Proposal (Decider)',
        stepType: 'AUTOMATED',
        milestone: 'proposal',
        signalConfig: { signalName: SELENA_AGENT_SIGNAL },
        activities: [
          invokeAgent('invoke_decider', 'decider', {
            agentId: SELENA_DECIDER_AGENT_ID,
            subject: CLAIM_PROCESS_SUBJECT,
            input: deciderInput,
            onResult: { alwaysAsk: true },
            outputMapping: { decision: 'data' },
          }),
        ],
      },
      { stepId: 'block_route', stepName: 'Gate blocked the proposal', stepType: 'AUTOMATED' },
      { stepId: 'route', stepName: 'Gate route', stepType: 'AUTOMATED' },
      {
        stepId: 'advisor_review',
        stepName: 'Technical advisor approval',
        stepType: 'USER_TASK',
        milestone: 'decision',
        userTaskConfig: { assignedToRoles: [SELENA_ROLE_TECHNICAL_ADVISOR], formSchema: REVIEW_FORM, entityBindings: CLAIM_TASK_BINDINGS },
      },
      {
        stepId: 'qm_review',
        stepName: 'Quality manager approval',
        stepType: 'USER_TASK',
        milestone: 'decision',
        userTaskConfig: { assignedToRoles: [SELENA_ROLE_QUALITY_MANAGER], formSchema: REVIEW_FORM, entityBindings: CLAIM_TASK_BINDINGS },
      },
      {
        stepId: 'manual_review',
        stepName: 'Manual review (gate blocked twice)',
        stepType: 'USER_TASK',
        milestone: 'decision',
        userTaskConfig: {
          assignedToRoles: [SELENA_ROLE_TECHNICAL_ADVISOR, SELENA_ROLE_QUALITY_MANAGER],
          formSchema: MANUAL_REVIEW_FORM,
          entityBindings: CLAIM_TASK_BINDINGS,
        },
      },
      {
        stepId: 'apply',
        stepName: 'Apply approved status',
        stepType: 'AUTOMATED',
        activities: [
          updateEntity('apply_disposition', 'applied', 'selena_demo.claim.apply_disposition', {
            claimId: '{{context.claimId}}',
            proposedStatus: '{{context.decision.proposedStatus}}',
          }),
        ],
      },
      {
        stepId: 'apply_manual',
        stepName: 'Apply manual status',
        stepType: 'AUTOMATED',
        activities: [
          updateEntity('apply_manual_disposition', 'applied', 'selena_demo.claim.apply_disposition', {
            claimId: '{{context.claimId}}',
            proposedStatus: '{{context.manualStatus}}',
          }),
        ],
      },
      {
        stepId: 'communicate',
        stepName: 'Customer reply (Communicator)',
        stepType: 'AUTOMATED',
        milestone: 'communication',
        signalConfig: { signalName: SELENA_AGENT_SIGNAL },
        activities: [
          invokeAgent('invoke_communicator', 'communicator', {
            agentId: SELENA_COMMUNICATOR_AGENT_ID,
            subject: CLAIM_PROCESS_SUBJECT,
            input: {
              claimId: '{{context.claimId}}',
              evidence: '{{context.evidence}}',
              decision: '{{context.decision}}',
            },
            onResult: { alwaysAsk: true },
            review: { assignedToRoles: [SELENA_ROLE_TECHNICAL_ADVISOR], priority: 'medium' },
          }),
        ],
      },
      {
        stepId: 'record_reply',
        stepName: 'Record customer reply',
        stepType: 'AUTOMATED',
        activities: [
          updateEntity('record_customer_reply', 'reply', 'selena_demo.customer_reply.record', {
            claimId: '{{context.claimId}}',
            proposalPayload: '{{context.proposalPayload}}',
          }),
        ],
      },
      {
        stepId: 'remedy_gate',
        stepName: 'Remedy gate (R5, R6)',
        stepType: 'AUTOMATED',
      },
      {
        stepId: 'remedy_qm_review',
        stepName: 'Quality manager approval of the remedy',
        stepType: 'USER_TASK',
        userTaskConfig: { assignedToRoles: [SELENA_ROLE_QUALITY_MANAGER], formSchema: REMEDY_REVIEW_FORM, entityBindings: CLAIM_TASK_BINDINGS },
      },
      {
        stepId: 'execute_remedies',
        stepName: 'Execute approved remedies',
        stepType: 'AUTOMATED',
        activities: [
          updateEntity('execute_remedies', 'remedies', 'selena_demo.remedy.execute', {
            claimId: '{{context.claimId}}',
            proposalPayload: '{{context.proposalPayload}}',
            workflowInstanceId: '{{workflow.instanceId}}',
          }),
        ],
      },
      {
        stepId: 'closure_check',
        stepName: 'Closure check (R9)',
        stepType: 'AUTOMATED',
      },
      {
        stepId: SELENA_AWAIT_QA_STEP_ID,
        stepName: 'Waiting for the lot quality alert decision (R9)',
        stepType: 'WAIT_FOR_SIGNAL',
        signalConfig: { signalName: SELENA_LOT_ALERT_SIGNAL },
      },
      { stepId: 'closure', stepName: 'Closure', stepType: 'AUTOMATED', milestone: 'closure' },
      { stepId: 'end', stepName: 'Done', stepType: 'END' },
    ],
    transitions: [
      { transitionId: 't_start', fromStepId: 'start', toStepId: 'intake', trigger: 'auto', priority: 100 },
      { transitionId: 't_intake', fromStepId: 'intake', toStepId: 'analysis', trigger: 'auto', priority: 100 },
      {
        transitionId: 't_analysis',
        fromStepId: 'analysis',
        toStepId: 'decide',
        trigger: 'auto',
        priority: 100,
        activities: [updateEntity('gate_prepare', 'prep', 'selena_demo.gate.prepare', gatePrepareInput)],
      },
      {
        transitionId: 't_decided',
        fromStepId: 'decide',
        toStepId: 'route',
        trigger: 'auto',
        priority: 100,
        kind: 'outcome',
        outcomeKind: 'researcher',
        activities: [
          updateEntity('gate_evaluate', 'gate', 'selena_demo.gate.evaluate', {
            claimId: '{{context.claimId}}',
            evidence: '{{context.evidence}}',
            decision: '{{context.decision}}',
            customerSegment: '{{context.prep.result.customerSegment}}',
            lotAlertActive: '{{context.prep.result.lotAlertActive}}',
          }),
        ],
      },
      {
        transitionId: 't_decider_blocked',
        fromStepId: 'decide',
        toStepId: 'block_route',
        trigger: 'auto',
        priority: 90,
        kind: 'outcome',
        outcomeKind: 'guardrailBlocked',
        activities: [
          updateEntity('gate_record_block', 'prep', 'selena_demo.gate.record_block', {
            claimId: '{{context.claimId}}',
            workflowInstanceId: '{{workflow.instanceId}}',
            attempt: '{{context.prep.result.attempt}}',
            customerSegment: '{{context.prep.result.customerSegment}}',
            lotAlertActive: '{{context.prep.result.lotAlertActive}}',
            temperatureAssessment: '{{context.prep.result.temperatureAssessment}}',
          }),
        ],
      },
      {
        transitionId: 't_block_retry',
        fromStepId: 'block_route',
        toStepId: 'decide',
        trigger: 'auto',
        priority: 100,
        condition: { field: 'prep.result.blockRoute', operator: '=', value: 'retry' },
      },
      { transitionId: 't_block_manual', fromStepId: 'block_route', toStepId: 'manual_review', trigger: 'auto', priority: 0 },
      {
        transitionId: 't_route_qm',
        fromStepId: 'route',
        toStepId: 'qm_review',
        trigger: 'auto',
        priority: 100,
        condition: { field: 'gate.result.route', operator: '=', value: 'quality_manager' },
      },
      {
        transitionId: 't_route_blocked',
        fromStepId: 'route',
        toStepId: 'manual_review',
        trigger: 'auto',
        priority: 90,
        condition: { field: 'gate.result.route', operator: '=', value: 'blocked' },
      },
      {
        transitionId: 't_route_auto',
        fromStepId: 'route',
        toStepId: 'apply',
        trigger: 'auto',
        priority: 80,
        condition: { field: 'gate.result.route', operator: '=', value: 'auto' },
      },
      { transitionId: 't_route_advisor', fromStepId: 'route', toStepId: 'advisor_review', trigger: 'auto', priority: 0 },
      ...(['advisor_review', 'qm_review'] as const).flatMap((stepId) => [
        {
          transitionId: `t_${stepId}_approve`,
          fromStepId: stepId,
          toStepId: 'apply',
          trigger: 'auto',
          priority: 100,
          condition: { field: 'approval', operator: '=', value: 'approve' },
        },
        { transitionId: `t_${stepId}_reject`, fromStepId: stepId, toStepId: 'closure', trigger: 'auto', priority: 0 },
      ]),
      {
        transitionId: 't_manual_approve',
        fromStepId: 'manual_review',
        toStepId: 'apply_manual',
        trigger: 'auto',
        priority: 100,
        condition: { field: 'approval', operator: '=', value: 'approve' },
      },
      { transitionId: 't_manual_reject', fromStepId: 'manual_review', toStepId: 'closure', trigger: 'auto', priority: 0 },
      { transitionId: 't_applied', fromStepId: 'apply', toStepId: 'communicate', trigger: 'auto', priority: 100 },
      {
        transitionId: 't_applied_manual',
        fromStepId: 'apply_manual',
        toStepId: 'closure_check',
        trigger: 'auto',
        priority: 100,
        activities: [closureCheckActivity()],
      },
      {
        transitionId: 't_reply_approved',
        fromStepId: 'communicate',
        toStepId: 'remedy_gate',
        trigger: 'auto',
        priority: 100,
        kind: 'outcome',
        outcomeKind: 'approved',
        activities: [remedyGateActivity()],
      },
      {
        transitionId: 't_reply_rejected',
        fromStepId: 'communicate',
        toStepId: 'closure_check',
        trigger: 'auto',
        priority: 90,
        kind: 'outcome',
        outcomeKind: 'rejected',
        activities: [closureCheckActivity()],
      },
      {
        transitionId: 't_remedy_qm',
        fromStepId: 'remedy_gate',
        toStepId: 'remedy_qm_review',
        trigger: 'auto',
        priority: 100,
        condition: { field: 'remedy.result.route', operator: '=', value: 'quality_manager' },
      },
      { transitionId: 't_remedy_execute', fromStepId: 'remedy_gate', toStepId: 'record_reply', trigger: 'auto', priority: 0 },
      { transitionId: 't_remedy_reviewed', fromStepId: 'remedy_qm_review', toStepId: 'record_reply', trigger: 'auto', priority: 100 },
      { transitionId: 't_recorded', fromStepId: 'record_reply', toStepId: 'execute_remedies', trigger: 'auto', priority: 100 },
      {
        transitionId: 't_remedies_done',
        fromStepId: 'execute_remedies',
        toStepId: 'closure_check',
        trigger: 'auto',
        priority: 100,
        activities: [closureCheckActivity()],
      },
      {
        transitionId: 't_closure_hold',
        fromStepId: 'closure_check',
        toStepId: SELENA_AWAIT_QA_STEP_ID,
        trigger: 'auto',
        priority: 100,
        condition: { field: 'closureCheck.result.hold', operator: '=', value: true },
      },
      { transitionId: 't_closure_free', fromStepId: 'closure_check', toStepId: 'closure', trigger: 'auto', priority: 0 },
      { transitionId: 't_qa_decided', fromStepId: SELENA_AWAIT_QA_STEP_ID, toStepId: 'closure', trigger: 'auto', priority: 100 },
      {
        transitionId: 't_closed',
        fromStepId: 'closure',
        toStepId: 'end',
        trigger: 'auto',
        priority: 100,
        activities: [claimCloseActivity()],
      },
    ],
  }
}
