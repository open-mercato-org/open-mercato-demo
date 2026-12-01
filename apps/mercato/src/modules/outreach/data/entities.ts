import { OptionalProps } from '@mikro-orm/core'
import { Entity, Index, PrimaryKey, Property } from '@mikro-orm/decorators/legacy'
import type {
  DraftChannel,
  DraftOrigin,
  DraftStatus,
  SupersededReason,
  TouchAction,
  TouchChannel,
  TouchOutcome,
} from './constants'

export type MatchLeafTrace = {
  field: string
  operator: string
  expected: unknown
  actual: unknown
  passed: boolean
}

export type HookMatchReason = {
  useWhen: MatchLeafTrace[]
  dontUseWhen: MatchLeafTrace[]
  matchedAt: string
}

export type FigureUsed = {
  key: string
  label: string | null
  value: string
  unit: string | null
}

@Entity({ tableName: 'outreach_drafts' })
@Index({ name: 'outreach_drafts_prospect_idx', properties: ['organizationId', 'prospectId', 'status'] })
@Index({ name: 'outreach_drafts_hook_idx', properties: ['organizationId', 'hookId', 'status'] })
@Index({ name: 'outreach_drafts_person_idx', properties: ['organizationId', 'customerPersonId'] })
@Index({
  name: 'outreach_drafts_active_unique',
  expression:
    'create unique index "outreach_drafts_active_unique" on "outreach_drafts" ("organization_id", "prospect_id", "channel") where "deleted_at" is null and "status" in (\'pending_approval\', \'approved\')',
})
export class OutreachDraft {
  [OptionalProps]?:
    | 'createdAt'
    | 'updatedAt'
    | 'deletedAt'
    | 'status'
    | 'edited'
    | 'factsUsed'
    | 'figuresUsed'
    | 'subject'
    | 'originalBody'
    | 'agentRunId'
    | 'approvedByUserId'
    | 'approvedAt'
    | 'supersededReason'
    | 'hookTitle'
    | 'createdByUserId'

  @PrimaryKey({ type: 'uuid', defaultRaw: 'gen_random_uuid()' })
  id!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ name: 'prospect_id', type: 'uuid' })
  prospectId!: string

  @Property({ name: 'customer_person_id', type: 'uuid' })
  customerPersonId!: string

  @Property({ name: 'hook_id', type: 'uuid' })
  hookId!: string

  @Property({ name: 'hook_title', type: 'varchar', length: 200, nullable: true })
  hookTitle?: string | null

  @Property({ name: 'hook_match_reason', type: 'jsonb', nullable: true })
  hookMatchReason?: HookMatchReason | null

  @Property({ name: 'channel', type: 'varchar', length: 40 })
  channel!: DraftChannel

  @Property({ name: 'subject', type: 'varchar', length: 120, nullable: true })
  subject?: string | null

  @Property({ name: 'body', type: 'text' })
  body!: string

  @Property({ name: 'original_body', type: 'text', nullable: true })
  originalBody?: string | null

  @Property({ name: 'char_count', type: 'int' })
  charCount!: number

  @Property({ name: 'status', type: 'varchar', length: 30 })
  status: DraftStatus = 'pending_approval'

  @Property({ name: 'facts_used', type: 'text[]' })
  factsUsed: string[] = []

  @Property({ name: 'figures_used', type: 'jsonb' })
  figuresUsed: FigureUsed[] = []

  @Property({ name: 'origin', type: 'varchar', length: 20 })
  origin!: DraftOrigin

  @Property({ name: 'agent_run_id', type: 'varchar', length: 100, nullable: true })
  agentRunId?: string | null

  @Property({ name: 'edited', type: 'boolean' })
  edited: boolean = false

  @Property({ name: 'created_by_user_id', type: 'uuid', nullable: true })
  createdByUserId?: string | null

  @Property({ name: 'approved_by_user_id', type: 'uuid', nullable: true })
  approvedByUserId?: string | null

  @Property({ name: 'approved_at', type: Date, nullable: true })
  approvedAt?: Date | null

  @Property({ name: 'superseded_reason', type: 'varchar', length: 40, nullable: true })
  supersededReason?: SupersededReason | null

  @Property({ name: 'created_at', type: Date, onCreate: () => new Date() })
  createdAt: Date = new Date()

  @Property({ name: 'updated_at', type: Date, onCreate: () => new Date(), onUpdate: () => new Date() })
  updatedAt: Date = new Date()

  @Property({ name: 'deleted_at', type: Date, nullable: true })
  deletedAt?: Date | null
}

@Entity({ tableName: 'outreach_touches' })
@Index({
  name: 'outreach_touches_prospect_occurred_idx',
  expression:
    'create index "outreach_touches_prospect_occurred_idx" on "outreach_touches" ("organization_id", "prospect_id", "occurred_at" desc)',
})
@Index({ name: 'outreach_touches_due_idx', properties: ['organizationId', 'outcome', 'followUpDueAt'] })
@Index({ name: 'outreach_touches_person_idx', properties: ['organizationId', 'customerPersonId'] })
export class OutreachTouch {
  [OptionalProps]?:
    | 'createdAt'
    | 'updatedAt'
    | 'deletedAt'
    | 'draftId'
    | 'text'
    | 'note'
    | 'followUpDueAt'
    | 'customerInteractionId'
    | 'customerCompanyId'
    | 'ownerUserId'
    | 'outcomeAt'

  @PrimaryKey({ type: 'uuid', defaultRaw: 'gen_random_uuid()' })
  id!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ name: 'prospect_id', type: 'uuid' })
  prospectId!: string

  @Property({ name: 'customer_person_id', type: 'uuid' })
  customerPersonId!: string

  @Property({ name: 'customer_company_id', type: 'uuid', nullable: true })
  customerCompanyId?: string | null

  @Property({ name: 'draft_id', type: 'uuid', nullable: true })
  draftId?: string | null

  @Property({ name: 'channel', type: 'varchar', length: 20 })
  channel!: TouchChannel

  @Property({ name: 'action', type: 'varchar', length: 30 })
  action!: TouchAction

  @Property({ name: 'outcome', type: 'varchar', length: 20 })
  outcome!: TouchOutcome

  @Property({ name: 'outcome_at', type: Date, nullable: true })
  outcomeAt?: Date | null

  @Property({ name: 'sender_user_id', type: 'uuid' })
  senderUserId!: string

  @Property({ name: 'owner_user_id', type: 'uuid', nullable: true })
  ownerUserId?: string | null

  @Property({ name: 'occurred_at', type: Date })
  occurredAt!: Date

  @Property({ name: 'text', type: 'text', nullable: true })
  text?: string | null

  @Property({ name: 'note', type: 'text', nullable: true })
  note?: string | null

  @Property({ name: 'follow_up_due_at', type: Date, nullable: true })
  followUpDueAt?: Date | null

  @Property({ name: 'customer_interaction_id', type: 'uuid', nullable: true })
  customerInteractionId?: string | null

  @Property({ name: 'created_at', type: Date, onCreate: () => new Date() })
  createdAt: Date = new Date()

  @Property({ name: 'updated_at', type: Date, onCreate: () => new Date(), onUpdate: () => new Date() })
  updatedAt: Date = new Date()

  @Property({ name: 'deleted_at', type: Date, nullable: true })
  deletedAt?: Date | null
}

@Entity({ tableName: 'outreach_prospect_holds' })
@Index({ name: 'outreach_prospect_holds_prospect_idx', properties: ['organizationId', 'prospectId', 'heldAt'] })
export class OutreachProspectHold {
  [OptionalProps]?: 'createdAt' | 'updatedAt' | 'deletedAt' | 'resumedAt' | 'resumedByUserId' | 'resumeReason'

  @PrimaryKey({ type: 'uuid', defaultRaw: 'gen_random_uuid()' })
  id!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ name: 'prospect_id', type: 'uuid' })
  prospectId!: string

  @Property({ name: 'unanswered_count', type: 'int' })
  unansweredCount!: number

  @Property({ name: 'held_at', type: Date })
  heldAt!: Date

  @Property({ name: 'resumed_at', type: Date, nullable: true })
  resumedAt?: Date | null

  @Property({ name: 'resumed_by_user_id', type: 'uuid', nullable: true })
  resumedByUserId?: string | null

  @Property({ name: 'resume_reason', type: 'varchar', length: 500, nullable: true })
  resumeReason?: string | null

  @Property({ name: 'created_at', type: Date, onCreate: () => new Date() })
  createdAt: Date = new Date()

  @Property({ name: 'updated_at', type: Date, onCreate: () => new Date(), onUpdate: () => new Date() })
  updatedAt: Date = new Date()

  @Property({ name: 'deleted_at', type: Date, nullable: true })
  deletedAt?: Date | null
}
