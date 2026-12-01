export const PROSPECTS_MODULE_ID = 'prospects' as const

export const PROSPECT_COMPANY_PROFILE_ENTITY_ID = 'prospects:prospect_company_profile' as const
export const PROSPECT_COMPANY_FACT_ENTITY_ID = 'prospects:prospect_company_fact' as const
export const PROSPECT_SEAT_ENTITY_ID = 'prospects:prospect_seat' as const
export const PROSPECT_TEAM_CONNECTION_ENTITY_ID = 'prospects:prospect_team_connection' as const
export const PROSPECT_ENTITY_ID = 'prospects:prospect' as const

export const PROSPECT_COMPANY_PROFILE_RESOURCE_KIND = 'prospects.company_profile' as const
export const PROSPECT_FACT_RESOURCE_KIND = 'prospects.fact' as const
export const PROSPECT_SEAT_RESOURCE_KIND = 'prospects.seat' as const
export const PROSPECT_CONNECTION_RESOURCE_KIND = 'prospects.connection' as const
export const PROSPECT_RESOURCE_KIND = 'prospects.prospect' as const

export const PROSPECT_ENRICHER_TARGET = 'prospects.prospect' as const

export const COMPANY_SOURCES = ['manual', 'import', 'agent'] as const
export type CompanySource = (typeof COMPANY_SOURCES)[number]

export const RESEARCH_STATUSES = ['pending', 'researching', 'researched', 'failed'] as const
export type ResearchStatus = (typeof RESEARCH_STATUSES)[number]

export const FACT_STATUSES = ['confirmed', 'likely', 'rejected'] as const
export type FactStatus = (typeof FACT_STATUSES)[number]

export const RECORD_ORIGINS = ['agent', 'human'] as const
export type RecordOrigin = (typeof RECORD_ORIGINS)[number]

export const SEAT_ROLES = ['champion', 'backup'] as const
export type SeatRole = (typeof SEAT_ROLES)[number]
export const MAX_SEAT_RANK = 3

export const CONNECTION_STRENGTHS = ['knows_well', 'knows', 'met'] as const
export type ConnectionStrength = (typeof CONNECTION_STRENGTHS)[number]

export const CONNECTION_SOURCES = ['linkedin_export', 'manual'] as const
export type ConnectionSource = (typeof CONNECTION_SOURCES)[number]

export const WARMTH_LEVELS = ['advocate', 'ally', 'acquaintance', 'connected', 'cold'] as const
export type WarmthLevel = (typeof WARMTH_LEVELS)[number]

export const BANDS = ['hot', 'warm', 'nurture'] as const
export type Band = (typeof BANDS)[number]

export const NEXT_ACTIONS = ['ask_for_call', 'ask_for_intro', 'dm', 'connect', 'none'] as const
export type NextAction = (typeof NEXT_ACTIONS)[number]

export const OUTREACH_STATES = ['active', 'awaiting_connection', 'follow_up_due', 'on_hold', 'converted'] as const
export type OutreachState = (typeof OUTREACH_STATES)[number]

export const WORK_LIST_TABS = ['next', 'confirm', 'on_hold'] as const
export type WorkListTab = (typeof WORK_LIST_TABS)[number]

export const WELL_KNOWN_FACT_KEYS = {
  industry: 'industry',
  headcount: 'headcount',
  hqCountry: 'hq_country',
} as const

export const TRIGGER_FACT_PREFIX = 'trigger:'

export const DEFAULT_CONFIDENCE_THRESHOLD = 0.7

export const TEXT_LIMITS = {
  companyName: 200,
  domain: 200,
  websiteUrl: 300,
  industry: 150,
  country: 2,
  notes: 2000,
  discoveryReason: 500,
  agentRunId: 100,
  factKey: 120,
  factValue: 1000,
  sourceUrl: 2000,
  rejectedReason: 500,
  seatTitle: 200,
  rationale: 1000,
  personName: 120,
  profileUrl: 500,
  connectionName: 240,
  connectionCompany: 200,
  connectionPosition: 200,
  takeOverReason: 500,
} as const

export const COMPANY_IMPORT_MAX_ROWS = 500
export const COMPANY_IMPORT_MAX_BYTES = 1_000_000
export const CONNECTIONS_IMPORT_MAX_ROWS = 30_000
export const CONNECTIONS_IMPORT_MAX_BYTES = 6_000_000
export const IMPORT_PREVIEW_TTL_MS = 30 * 60 * 1000
export const RESCORE_BATCH_SIZE = 100

export const PROSPECTS_RESCORE_QUEUE = 'prospects-rescore'
export const PROSPECTS_COMPANY_IMPORT_QUEUE = 'prospects-company-import'

export const RESCORE_JOB_TYPE = 'prospects.prospects.rescore'
export const COMPANY_IMPORT_JOB_TYPE = 'prospects.companies.import'

export const PROSPECTS_FEATURES = {
  view: 'prospects.view',
  companiesManage: 'prospects.companies.manage',
  import: 'prospects.import',
  factsManage: 'prospects.facts.manage',
  factsConfirm: 'prospects.facts.confirm',
  seatsManage: 'prospects.seats.manage',
  connectionsImport: 'prospects.connections.import',
  warmthSet: 'prospects.warmth.set',
  takeOver: 'prospects.ownership.take_over',
  reassign: 'prospects.ownership.reassign',
  delegate: 'prospects.ownership.delegate',
} as const

export const OPERATOR_REQUIRED_FEATURES = [PROSPECTS_FEATURES.view, PROSPECTS_FEATURES.factsConfirm] as const

export const PROSPECTS_AGENT_FEATURES = [
  PROSPECTS_FEATURES.view,
  PROSPECTS_FEATURES.companiesManage,
  PROSPECTS_FEATURES.factsManage,
  PROSPECTS_FEATURES.seatsManage,
] as const
