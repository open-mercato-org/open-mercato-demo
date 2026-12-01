import { MESSAGE_DRAFTER_AGENT_ID, PROCESS_WORKFLOW_IDS } from '../data/constants'
import {
  END_STEP,
  FAILED_STEP,
  agentErrorTransitions,
  autoTransition,
  failureTransition,
  functionActivity,
  invokeAgentActivity,
  spreadInput,
  type BizdevWorkflowSeed,
} from './shared'

const SUBJECT = '{{context.prospectId}}'
export const DRAFTER_INPUT_KEYS = [
  'prospectId',
  'person',
  'company',
  'warmthLevel',
  'nextAction',
  'channel',
  'limits',
  'hook',
  'matchReason',
  'facts',
  'repair',
] as const
const DRAFT_SUBJECT = {
  subjectType: 'prospects:prospect',
  subjectId: SUBJECT,
  subjectLabel: '{{context.draft_prepare.result.subjectLabel}}',
}

export const draftWorkflow: BizdevWorkflowSeed = {
  workflowId: PROCESS_WORKFLOW_IDS.draft,
  workflowName: 'BizDev — match a hook and draft a message',
  description:
    'Started for the champion when the prospect is scored (and no draft is active) or a fact is confirmed: the deterministic hook matcher picks a Live hook (no hook: stop and record the reason), the message drafter writes one message, the outreach guards (channel limit, labelled numbers) run with one repair attempt, and outreach.draft.create stores it as pending_approval for the owner.',
  metadata: { category: 'Agents', tags: ['agent', 'bizdev', 'draft'], icon: 'pen-line' },
  definition: {
    contextSchema: {
      input: {
        fields: [{ name: 'prospectId', type: 'text', label: 'Prospect ID', required: true }],
      },
    },
    steps: [
      { stepId: 'start', stepName: 'Prospect scored', stepType: 'START' },
      {
        stepId: 'matched',
        stepName: 'Hook matched',
        stepType: 'AUTOMATED',
        description: 'The deterministic hook matcher ran; with no hook the reason is recorded and the process stops.',
      },
      {
        stepId: 'drafting',
        stepName: 'Draft the message',
        stepType: 'AUTOMATED',
        description: 'bizdev_agents.message_drafter writes one message from the matched hook and the confirmed facts.',
        activities: [
          invokeAgentActivity('invoke_message_drafter', MESSAGE_DRAFTER_AGENT_ID, spreadInput('context.draft_prepare.result.agentInput', DRAFTER_INPUT_KEYS), 'draftResult', DRAFT_SUBJECT),
        ],
      },
      {
        stepId: 'checked',
        stepName: 'Guards checked',
        stepType: 'AUTOMATED',
        description: 'Channel limit and labelled numbers were checked; a passing draft is stored as pending_approval.',
      },
      {
        stepId: 'repairing',
        stepName: 'Repair the draft',
        stepType: 'AUTOMATED',
        description: 'One repair attempt with the guard error text.',
        activities: [
          invokeAgentActivity('invoke_message_drafter_repair', MESSAGE_DRAFTER_AGENT_ID, spreadInput('context.draft_finalize.result.repairInput', DRAFTER_INPUT_KEYS), 'repairResult', DRAFT_SUBJECT),
        ],
      },
      FAILED_STEP,
      END_STEP,
    ],
    transitions: [
      autoTransition('t_start', 'start', 'matched', {
        name: 'Match a hook',
        activities: [functionActivity('draft_prepare', 'bizdev_agents.draft_prepare', { prospectId: SUBJECT })],
      }),
      autoTransition('t_draft', 'matched', 'drafting', {
        name: 'A Live hook fits',
        condition: { field: 'draft_prepare.result.shouldDraft', operator: '=', value: true },
      }),
      autoTransition('t_no_hook', 'matched', 'end', {
        name: 'No hook fits',
        priority: 50,
        condition: { field: 'draft_prepare.result.shouldDraft', operator: '=', value: false },
      }),
      autoTransition('t_drafted', 'drafting', 'checked', {
        name: 'Check the guards',
        kind: 'outcome',
        outcomeKind: 'researcher',
        activities: [
          functionActivity('draft_finalize', 'bizdev_agents.draft_finalize', {
            prospectId: SUBJECT,
            attempt: 1,
            prepared: '{{context.draft_prepare.result}}',
            result: '{{context.draftResult}}',
          }),
        ],
      }),
      autoTransition('t_repair', 'checked', 'repairing', {
        name: 'Repair once',
        condition: { field: 'draft_finalize.result.needsRepair', operator: '=', value: true },
      }),
      autoTransition('t_checked_done', 'checked', 'end', {
        name: 'Done',
        priority: 50,
        condition: { field: 'draft_finalize.result.needsRepair', operator: '=', value: false },
      }),
      autoTransition('t_repaired', 'repairing', 'end', {
        name: 'Check the repaired draft',
        kind: 'outcome',
        outcomeKind: 'researcher',
        activities: [
          functionActivity('draft_finalize_repair', 'bizdev_agents.draft_finalize', {
            prospectId: SUBJECT,
            attempt: 2,
            prepared: '{{context.draft_prepare.result}}',
            result: '{{context.repairResult}}',
          }),
        ],
      }),
      ...agentErrorTransitions('drafting', 'draft', SUBJECT),
      ...agentErrorTransitions('repairing', 'draft', SUBJECT),
      failureTransition('t_start_error', 'start', 'draft', SUBJECT, 'matching'),
      failureTransition('t_matched_error', 'matched', 'draft', SUBJECT, 'matching'),
      failureTransition('t_drafting_error', 'drafting', 'draft', SUBJECT, 'drafting'),
      failureTransition('t_checked_error', 'checked', 'draft', SUBJECT, 'drafting'),
      failureTransition('t_repairing_error', 'repairing', 'draft', SUBJECT, 'repairing'),
      autoTransition('t_failed', 'failed', 'end', { name: 'Finish' }),
    ],
  },
}
