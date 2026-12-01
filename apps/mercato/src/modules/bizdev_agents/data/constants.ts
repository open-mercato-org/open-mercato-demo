export const BIZDEV_AGENTS_MODULE_ID = 'bizdev_agents' as const

export const COMPANY_SCOUT_AGENT_ID = 'bizdev_agents.company_scout' as const
export const COMPANY_RESEARCHER_AGENT_ID = 'bizdev_agents.company_researcher' as const
export const MESSAGE_DRAFTER_AGENT_ID = 'bizdev_agents.message_drafter' as const

export const BIZDEV_AGENT_IDS = [COMPANY_SCOUT_AGENT_ID, COMPANY_RESEARCHER_AGENT_ID, MESSAGE_DRAFTER_AGENT_ID] as const
export type BizdevAgentId = (typeof BIZDEV_AGENT_IDS)[number]

export const WRITER_PRINCIPAL_SUFFIX = '.writer'

export function writerPrincipalId(agentId: BizdevAgentId): string {
  return `${agentId}${WRITER_PRINCIPAL_SUFFIX}`
}

export function agentIdOfPrincipal(agentDefinitionId: string): string {
  return agentDefinitionId.endsWith(WRITER_PRINCIPAL_SUFFIX)
    ? agentDefinitionId.slice(0, -WRITER_PRINCIPAL_SUFFIX.length)
    : agentDefinitionId
}

export const PROCESS_KEYS = ['scout', 'research', 'draft'] as const
export type ProcessKey = (typeof PROCESS_KEYS)[number]

export const PROCESS_WORKFLOW_IDS: Record<ProcessKey, string> = {
  scout: 'bizdev_agents_scout_v1',
  research: 'bizdev_agents_research_v1',
  draft: 'bizdev_agents_draft_v1',
}

export const PROCESS_NAMES: Record<ProcessKey, string> = {
  scout: 'bizdev.scout',
  research: 'bizdev.research',
  draft: 'bizdev.draft',
}

export const PIPELINE_SUBJECT_KINDS = ['strategy', 'company', 'prospect'] as const
export type PipelineSubjectKind = (typeof PIPELINE_SUBJECT_KINDS)[number]

export const PIPELINE_STATUSES = ['queued', 'running', 'done', 'failed', 'no_hook', 'draft_failed', 'skipped'] as const
export type PipelineStatus = (typeof PIPELINE_STATUSES)[number]

export const PIPELINE_STEPS = [
  'queued',
  'scouting',
  'scouted',
  'researching',
  'researched',
  'matching',
  'drafting',
  'repairing',
  'draft_ready',
  'no_hook',
  'draft_failed',
  'failed',
] as const
export type PipelineStep = (typeof PIPELINE_STEPS)[number]

export const SOURCE_FLOW_STEPS = [
  'strategy',
  'company_in',
  'research',
  'scoring',
  'hook_match',
  'draft',
  'approval',
  'log_convert',
] as const
export type SourceFlowStep = (typeof SOURCE_FLOW_STEPS)[number]

export const BIZDEV_AGENTS_FEATURES = {
  run: 'bizdev_agents.run',
  historyView: 'bizdev_agents.history.view',
  rollupView: 'bizdev_agents.rollup.view',
  evalsManage: 'bizdev_agents.evals.manage',
} as const

export const WEB_SEARCH_FEATURE = 'agent_orchestrator.web_search'
export const WEB_FETCH_FEATURE = 'agent_orchestrator.web_fetch'

export const AGENT_READ_FEATURES = [
  'bizdev_playbooks.strategies.view',
  'bizdev_playbooks.hooks.view',
  'prospects.view',
  'outreach.view',
  'customers.companies.view',
  'customers.people.view',
] as const

export const AGENT_FORBIDDEN_FEATURES = [
  'outreach.drafts.approve',
  'outreach.drafts.manage',
  'outreach.touches.log',
  'outreach.prospects.resume',
  'customers.people.manage',
  'customers.companies.manage',
  'customers.deals.manage',
] as const

export const AGENT_WRITE_COMMANDS: Record<BizdevAgentId, readonly string[]> = {
  [COMPANY_SCOUT_AGENT_ID]: ['prospects.company.add'],
  [COMPANY_RESEARCHER_AGENT_ID]: ['prospects.fact.record', 'prospects.seat.set'],
  [MESSAGE_DRAFTER_AGENT_ID]: ['outreach.draft.create'],
}

export const WORKFLOW_COMMAND_IDS = ['prospects.company.add', 'prospects.fact.record', 'prospects.seat.set', 'outreach.draft.create'] as const

export const AGENT_BUDGETS = {
  scout: { searches: 8, fetches: 10, maxSteps: 22, maxCompanies: 10 },
  researcher: { searches: 6, fetches: 8, maxSteps: 18, maxFacts: 12, maxSeats: 3 },
  drafter: { maxSteps: 1, repairs: 1 },
} as const

export const LINKEDIN_DENY_DOMAINS = ['linkedin.com'] as const

export const TEXT_LIMITS = {
  companyName: 200,
  domain: 200,
  url: 2000,
  sourceTitle: 300,
  whyItFits: 500,
  industry: 150,
  factKey: 120,
  factValue: 1000,
  quote: 300,
  personName: 240,
  seatTitle: 200,
  rationale: 1000,
  subject: 120,
  body: 1500,
  figure: 100,
  errorMessage: 2000,
  matchReason: 4000,
  stepLabel: 100,
} as const

export const PROSPECT_ENRICHER_TARGET = 'prospects.prospect' as const
export const PIPELINE_RUN_ENTITY_ID = 'bizdev_agents:bizdev_pipeline_run' as const
export const PIPELINE_RESOURCE_KIND = 'bizdev_agents.pipeline' as const

export const NOTIFICATION_DRAFT_READY = 'bizdev.draft.ready' as const

export const TEST_DOUBLES_ENV = 'OM_BIZDEV_TEST_DOUBLES' as const
export const TEST_DOUBLE_PROVIDER_ID = 'bizdev-test-double' as const

export const HISTORY_RESOURCE_KINDS = [
  'prospects.company_profile',
  'prospects.fact',
  'prospects.seat',
  'prospects.prospect',
  'outreach.draft',
  'outreach.touch',
  'delivery_projects.project',
  'delivery_projects.lead_link',
  'customers.deal',
  'customers.company',
  'customers.person',
] as const
