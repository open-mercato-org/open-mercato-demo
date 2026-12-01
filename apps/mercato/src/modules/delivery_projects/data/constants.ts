export const MODULE_ID = 'delivery_projects' as const

export const PROJECT_STATUSES = ['planned', 'active', 'on_hold', 'done', 'cancelled'] as const
export type ProjectStatus = (typeof PROJECT_STATUSES)[number]

export const MEMBER_ROLES = ['lead', 'member', 'sponsor'] as const
export type MemberRole = (typeof MEMBER_ROLES)[number]

export const MILESTONE_STATUSES = ['open', 'done', 'skipped'] as const
export type MilestoneStatus = (typeof MILESTONE_STATUSES)[number]

export const PROJECT_ENTITY_ID = 'delivery_projects:delivery_project' as const
export const MEMBER_ENTITY_ID = 'delivery_projects:delivery_project_member' as const
export const MILESTONE_ENTITY_ID = 'delivery_projects:delivery_project_milestone' as const
export const TEMPLATE_ENTITY_ID = 'delivery_projects:delivery_milestone_template' as const
export const LEAD_LINK_ENTITY_ID = 'delivery_projects:delivery_lead_link' as const

export const PROJECT_RESOURCE_KIND = 'delivery_projects.project' as const
export const MEMBER_RESOURCE_KIND = 'delivery_projects.member' as const
export const MILESTONE_RESOURCE_KIND = 'delivery_projects.milestone' as const
export const TEMPLATE_RESOURCE_KIND = 'delivery_projects.template' as const
export const LEAD_LINK_RESOURCE_KIND = 'delivery_projects.lead_link' as const

export const BIZDEV_PIPELINE_NAME = 'BizDev' as const
export const BIZDEV_LEAD_STAGE_LABEL = 'Lead (call booked)' as const
export const BIZDEV_STAGE_LABELS = [BIZDEV_LEAD_STAGE_LABEL, 'Qualified', 'Proposal'] as const
export const BIZDEV_DEAL_SOURCE = 'bizdev_outreach' as const
export const PIPELINE_CONFIG_PREFIX = 'bizdev_pipeline' as const

export const LIFECYCLE_DICTIONARY_KIND = 'lifecycle_stage' as const
export const LIFECYCLE_OPPORTUNITY = 'opportunity' as const
export const LIFECYCLE_CUSTOMER = 'customer' as const

export const DEFAULT_TEMPLATE_NAME = 'Pilot project' as const
export const DEFAULT_TEMPLATE_ITEMS: ReadonlyArray<{ title: string; offsetDays: number; sequence: number }> = [
  { title: 'Kick-off', offsetDays: 7, sequence: 1 },
  { title: 'Discovery workshop', offsetDays: 21, sequence: 2 },
  { title: 'Pilot live', offsetDays: 60, sequence: 3 },
  { title: 'Review & scale decision', offsetDays: 90, sequence: 4 },
]

export const NAME_MAX_LENGTH = 200
export const DESCRIPTION_MAX_LENGTH = 2000
export const TEMPLATE_ITEMS_MAX = 20
export const OFFSET_DAYS_MAX = 3650
export const SEQUENCE_MAX = 1000

export const PROSPECT_SERVICE_DI_KEY = 'prospectService' as const
export const DELIVERY_PROJECTS_SERVICE_DI_KEY = 'deliveryProjectsService' as const
