import type { AiAgentDefinition } from '@open-mercato/ai-assistant/modules/ai_assistant/lib/ai-agent-definition'
import { defineAgent } from '@open-mercato/enterprise/modules/agent_orchestrator/lib/sdk/defineAgent'
import {
  AGENT_BUDGETS,
  BIZDEV_AGENTS_MODULE_ID,
  COMPANY_RESEARCHER_AGENT_ID,
  COMPANY_SCOUT_AGENT_ID,
  MESSAGE_DRAFTER_AGENT_ID,
} from './data/constants'
import { companyResearchResultSchema, companyScoutResultSchema, messageDraftResultSchema } from './data/validators'
import { loadBizdevPrompt } from './lib/prompts'

export const SCOUT_TOOLS = ['agent_orchestrator.web_search', 'agent_orchestrator.web_fetch', 'bizdev_agents.get_strategy'] as const
export const RESEARCHER_TOOLS = ['agent_orchestrator.web_search', 'agent_orchestrator.web_fetch', 'bizdev_agents.get_company_context'] as const

export const aiAgents: AiAgentDefinition[] = [
  defineAgent({
    id: COMPANY_SCOUT_AGENT_ID,
    moduleId: BIZDEV_AGENTS_MODULE_ID,
    label: 'BizDev company scout',
    description: 'Finds companies that fit a BizDev strategy on the live web, with a why-it-fits sentence and sources.',
    instructions: loadBizdevPrompt('company_scout'),
    tools: [...SCOUT_TOOLS],
    loop: { maxSteps: AGENT_BUDGETS.scout.maxSteps },
    agentType: 'researcher',
    allowedActions: [],
    result: { kind: 'research', schema: companyScoutResultSchema },
    sampleInput: {
      strategy: {
        name: 'Mid-market logistics — DACH & PL',
        segment: 'Mid-market logistics',
        industries: ['logistics', 'freight forwarding', '3PL'],
        sizeMin: 200,
        sizeMax: 2000,
        geographies: ['DE', 'AT', 'CH', 'PL'],
        targetSeats: ['COO', 'Head of Operations', 'CTO'],
        triggers: [{ key: 'trigger:new_coo', label: 'New COO hired', maxAgeDays: 120 }],
      },
      exclude: { domains: [], names: [] },
      limit: 5,
    },
  }),
  defineAgent({
    id: COMPANY_RESEARCHER_AGENT_ID,
    moduleId: BIZDEV_AGENTS_MODULE_ID,
    label: 'BizDev company researcher',
    description: 'Researches one company on the live web: sourced, dated facts with confidence and up to three ranked seats.',
    instructions: loadBizdevPrompt('company_researcher'),
    tools: [...RESEARCHER_TOOLS],
    loop: { maxSteps: AGENT_BUDGETS.researcher.maxSteps },
    agentType: 'researcher',
    allowedActions: [],
    result: { kind: 'research', schema: companyResearchResultSchema },
    facts: [
      { label: 'Company', source: 'input', path: 'company.name', format: 'text' },
      { label: 'Facts found', source: 'output', path: 'data.facts.length', format: 'number' },
      { label: 'Seats found', source: 'output', path: 'data.seats.length', format: 'number' },
    ],
    sampleInput: {
      company: { id: null, name: 'Example Logistics GmbH', domain: 'example.com', websiteUrl: 'https://example.com', industry: 'logistics', country: 'DE', headcount: 640, knownFacts: [] },
      strategy: {
        targetSeats: ['COO', 'Head of Operations', 'CTO'],
        triggers: [{ key: 'trigger:new_coo', label: 'New COO hired', maxAgeDays: 120 }],
        industries: ['logistics'],
        sizeMin: 200,
        sizeMax: 2000,
        geographies: ['DE'],
      },
      factKeys: ['industry', 'headcount', 'hq_country', 'trigger:new_coo'],
    },
  }),
  defineAgent({
    id: MESSAGE_DRAFTER_AGENT_ID,
    moduleId: BIZDEV_AGENTS_MODULE_ID,
    label: 'BizDev message drafter',
    description: 'Writes one short outreach message from a matched Live hook and confirmed facts, within the channel limit.',
    instructions: loadBizdevPrompt('message_drafter'),
    tools: [],
    loop: { maxSteps: AGENT_BUDGETS.drafter.maxSteps },
    allowedActions: [],
    result: { kind: 'research', schema: messageDraftResultSchema },
    sampleInput: {
      prospectId: '00000000-0000-4000-8000-000000000001',
      person: { name: 'Anna Example', seat: 'COO' },
      company: { name: 'Example Logistics GmbH' },
      warmthLevel: 'connected',
      nextAction: 'connect',
      channel: 'linkedin_connection_note',
      limits: { body: 299, subject: null },
      hook: {
        id: '00000000-0000-4000-8000-000000000002',
        title: 'Dispatch automation',
        caseSummary: 'A carrier automated dispatch planning.',
        publishedCaseUrl: 'https://example.com/cases/dispatch',
        template: null,
        figures: ['Dispatch planning time: -32%'],
      },
      matchReason: 'company.industry in [logistics] ✓',
      facts: [{ id: '00000000-0000-4000-8000-000000000003', key: 'trigger:new_coo', value: 'Anna Example joined as COO', observedAt: '2026-10-20' }],
      repair: null,
    },
  }),
]

export default aiAgents
