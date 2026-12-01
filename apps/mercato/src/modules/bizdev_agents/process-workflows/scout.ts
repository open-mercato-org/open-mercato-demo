import { COMPANY_SCOUT_AGENT_ID, PROCESS_WORKFLOW_IDS } from '../data/constants'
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

const SUBJECT = '{{context.strategyId}}'
const SCOUT_INPUT_KEYS = ['strategy', 'exclude', 'limit'] as const

export const scoutWorkflow: BizdevWorkflowSeed = {
  workflowId: PROCESS_WORKFLOW_IDS.scout,
  workflowName: 'BizDev — find companies (scout)',
  description:
    'Manual "Find companies" on a strategy: the company scout searches the live web, then every candidate is added to the strategy through prospects.company.add (source agent, deduplicated) as the agent on behalf of the manager.',
  metadata: { category: 'Agents', tags: ['agent', 'bizdev', 'scout'], icon: 'search' },
  definition: {
    contextSchema: {
      input: {
        fields: [{ name: 'strategyId', type: 'text', label: 'Strategy ID', required: true }],
      },
    },
    steps: [
      { stepId: 'start', stepName: 'Find companies requested', stepType: 'START' },
      {
        stepId: 'scouting',
        stepName: 'Scout the live web',
        stepType: 'AUTOMATED',
        description: 'bizdev_agents.company_scout searches the live web for companies that fit the strategy.',
        activities: [
          invokeAgentActivity('invoke_company_scout', COMPANY_SCOUT_AGENT_ID, spreadInput('context.scout_prepare.result.agentInput', SCOUT_INPUT_KEYS), 'scoutResult', {
            subjectType: 'bizdev_playbooks:bizdev_strategy',
            subjectId: SUBJECT,
            subjectLabel: '{{context.scout_prepare.result.strategyName}}',
          }),
        ],
      },
      FAILED_STEP,
      END_STEP,
    ],
    transitions: [
      autoTransition('t_start', 'start', 'scouting', {
        name: 'Prepare the strategy brief',
        activities: [functionActivity('scout_prepare', 'bizdev_agents.scout_prepare', { strategyId: SUBJECT })],
      }),
      autoTransition('t_scouted', 'scouting', 'end', {
        name: 'Add the companies',
        kind: 'outcome',
        outcomeKind: 'researcher',
        activities: [functionActivity('scout_persist', 'bizdev_agents.scout_persist', { strategyId: SUBJECT, result: '{{context.scoutResult}}' })],
      }),
      ...agentErrorTransitions('scouting', 'scout', SUBJECT),
      failureTransition('t_start_error', 'start', 'scout', SUBJECT, 'scouting'),
      failureTransition('t_scouting_error', 'scouting', 'scout', SUBJECT, 'scouting'),
      autoTransition('t_failed', 'failed', 'end', { name: 'Finish' }),
    ],
  },
}
