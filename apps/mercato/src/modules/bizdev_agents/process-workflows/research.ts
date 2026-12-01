import { COMPANY_RESEARCHER_AGENT_ID, PROCESS_WORKFLOW_IDS } from '../data/constants'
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

const SUBJECT = '{{context.companyId}}'
const RESEARCH_INPUT_KEYS = ['company', 'strategy', 'factKeys'] as const

export const researchWorkflow: BizdevWorkflowSeed = {
  workflowId: PROCESS_WORKFLOW_IDS.research,
  workflowName: 'BizDev — research a company',
  description:
    'Started when a company is added to a strategy (prospects.company.added) or by Re-research: the company researcher collects sourced, dated facts and up to three ranked seats on the live web; facts are recorded through prospects.fact.record (confirmed or likely by the strategy confidence threshold) and seats through prospects.seat.set. Scoring then runs in prospects.',
  metadata: { category: 'Agents', tags: ['agent', 'bizdev', 'research'], icon: 'microscope' },
  definition: {
    contextSchema: {
      input: {
        fields: [
          { name: 'companyId', type: 'text', label: 'CRM company ID', required: true },
          { name: 'strategyId', type: 'text', label: 'Strategy ID', required: true },
        ],
      },
    },
    steps: [
      { stepId: 'start', stepName: 'Company added', stepType: 'START' },
      {
        stepId: 'researching',
        stepName: 'Research on the live web',
        stepType: 'AUTOMATED',
        description: 'bizdev_agents.company_researcher returns facts with source, date and confidence, plus up to 3 ranked seats.',
        activities: [
          invokeAgentActivity('invoke_company_researcher', COMPANY_RESEARCHER_AGENT_ID, spreadInput('context.research_prepare.result.agentInput', RESEARCH_INPUT_KEYS), 'researchResult', {
            subjectType: 'customers:customer_entity',
            subjectId: SUBJECT,
            subjectLabel: '{{context.research_prepare.result.companyName}}',
          }),
        ],
      },
      FAILED_STEP,
      END_STEP,
    ],
    transitions: [
      autoTransition('t_start', 'start', 'researching', {
        name: 'Mark researching',
        activities: [
          functionActivity('research_prepare', 'bizdev_agents.research_prepare', { companyId: SUBJECT, strategyId: '{{context.strategyId}}' }),
        ],
      }),
      autoTransition('t_researched', 'researching', 'end', {
        name: 'Record facts and seats',
        kind: 'outcome',
        outcomeKind: 'researcher',
        activities: [
          functionActivity('research_persist', 'bizdev_agents.research_persist', {
            companyId: SUBJECT,
            strategyId: '{{context.strategyId}}',
            result: '{{context.researchResult}}',
          }),
        ],
      }),
      ...agentErrorTransitions('researching', 'research', SUBJECT),
      failureTransition('t_start_error', 'start', 'research', SUBJECT, 'researching'),
      failureTransition('t_researching_error', 'researching', 'research', SUBJECT, 'researching'),
      autoTransition('t_failed', 'failed', 'end', { name: 'Finish' }),
    ],
  },
}
