export const OUTREACH_MODULE_ID = 'outreach' as const

export const DRAFT_CHANNELS = ['linkedin_connection_note', 'linkedin_dm', 'email', 'intro_request'] as const
export type DraftChannel = (typeof DRAFT_CHANNELS)[number]

export const DRAFT_STATUSES = ['pending_approval', 'approved', 'sent', 'discarded', 'superseded'] as const
export type DraftStatus = (typeof DRAFT_STATUSES)[number]

export const ACTIVE_DRAFT_STATUSES = ['pending_approval', 'approved'] as const satisfies readonly DraftStatus[]

export const DRAFT_ORIGINS = ['agent', 'human'] as const
export type DraftOrigin = (typeof DRAFT_ORIGINS)[number]

export const SUPERSEDED_REASONS = ['newer_draft', 'hook_not_live', 'owner_changed'] as const
export type SupersededReason = (typeof SUPERSEDED_REASONS)[number]

export const TOUCH_CHANNELS = ['linkedin', 'email', 'phone', 'meeting', 'other'] as const
export type TouchChannel = (typeof TOUCH_CHANNELS)[number]

export const TOUCH_ACTIONS = ['connection_request', 'message', 'follow_up', 'intro_request', 'call', 'meeting'] as const
export type TouchAction = (typeof TOUCH_ACTIONS)[number]

export const TOUCH_OUTCOMES = ['pending', 'accepted', 'replied', 'no_reply', 'declined', 'call_booked', 'bounced'] as const
export type TouchOutcome = (typeof TOUCH_OUTCOMES)[number]

export const FOLLOW_UP_ACTIONS = ['message', 'follow_up'] as const satisfies readonly TouchAction[]
export const REPLY_OUTCOMES = ['replied', 'accepted', 'call_booked'] as const satisfies readonly TouchOutcome[]

export const OUTREACH_STATES = ['active', 'awaiting_connection', 'follow_up_due', 'on_hold', 'converted'] as const
export type OutreachState = (typeof OUTREACH_STATES)[number]

export const NEXT_ACTIONS = ['ask_for_call', 'ask_for_intro', 'dm', 'connect', 'none'] as const
export type NextAction = (typeof NEXT_ACTIONS)[number]

export const FOLLOW_UP_AFTER_DAYS = 10
export const ON_HOLD_AFTER_UNANSWERED = 3
export const NOT_LOGGED_AFTER_DAYS = 2

export const TEXT_LIMITS = {
  touchText: 3000,
  touchNote: 1000,
  agentRunId: 100,
  resumeReason: 500,
  discardReason: 500,
  factsUsed: 50,
} as const

export const DRAFT_ENTITY_ID = 'outreach:outreach_draft' as const
export const TOUCH_ENTITY_ID = 'outreach:outreach_touch' as const
export const HOLD_ENTITY_ID = 'outreach:outreach_prospect_hold' as const

export const DRAFT_RESOURCE_KIND = 'outreach.draft' as const
export const TOUCH_RESOURCE_KIND = 'outreach.touch' as const
export const HOLD_RESOURCE_KIND = 'outreach.prospect_hold' as const

export const OUTREACH_FEATURES = {
  view: 'outreach.view',
  draftsCreate: 'outreach.drafts.create',
  draftsManage: 'outreach.drafts.manage',
  draftsApprove: 'outreach.drafts.approve',
  touchesLog: 'outreach.touches.log',
  prospectsResume: 'outreach.prospects.resume',
} as const

export const PROSPECTS_MANAGER_FEATURE = 'prospects.ownership.reassign' as const

export const BIZDEV_PLAYBOOK_SERVICE_KEY = 'bizdevPlaybookService' as const
export const BIZDEV_HOOK_MATCHER_KEY = 'bizdevHookMatcher' as const
export const PROSPECT_SERVICE_KEY = 'prospectService' as const

export const PROSPECT_ENRICHER_TARGET = 'prospects.prospect' as const
export const WORK_LIST_TABLE_ID = 'prospects.work-list' as const

export const FOLLOW_UP_SWEEP_QUEUE = 'outreach.follow_up_sweep' as const
export const FOLLOW_UP_SWEEP_CRON = '0 7 * * *' as const

export const CRM_INTERACTION_TYPE = 'outreach' as const
export const CRM_INTERACTION_SOURCE = 'outreach' as const

export const NOTIFICATION_FOLLOW_UP_DUE = 'outreach.follow_up_due' as const
export const NOTIFICATION_ON_HOLD = 'outreach.on_hold' as const
