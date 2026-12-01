import { OptionalProps } from '@mikro-orm/core'
import { Entity, Index, PrimaryKey, Property } from '@mikro-orm/decorators/legacy'
import type { PipelineStatus, PipelineSubjectKind, ProcessKey } from './constants'

export type PipelineMatchReason = {
  hookId: string | null
  hookTitle: string | null
  summary: string
  failedOn: string | null
}

export type PipelineRunDetails = Record<string, string | number | boolean | null>

@Entity({ tableName: 'bizdev_pipeline_runs' })
@Index({ name: 'bizdev_pipeline_runs_company_idx', properties: ['organizationId', 'customerCompanyId'] })
@Index({ name: 'bizdev_pipeline_runs_person_idx', properties: ['organizationId', 'customerPersonId'] })
@Index({ name: 'bizdev_pipeline_runs_prospect_idx', properties: ['organizationId', 'prospectId'] })
@Index({
  name: 'bizdev_pipeline_runs_subject_unique',
  expression:
    'create unique index "bizdev_pipeline_runs_subject_unique" on "bizdev_pipeline_runs" ("tenant_id", "organization_id", "subject_kind", "subject_id") where "deleted_at" is null',
})
export class BizdevPipelineRun {
  [OptionalProps]?:
    | 'createdAt'
    | 'updatedAt'
    | 'deletedAt'
    | 'customerCompanyId'
    | 'customerPersonId'
    | 'prospectId'
    | 'strategyId'
    | 'processInstanceId'
    | 'workflowInstanceId'
    | 'agentRunId'
    | 'agentId'
    | 'onBehalfOfUserId'
    | 'matchReason'
    | 'errorMessage'
    | 'details'
    | 'lastDraftBand'
    | 'lastDraftNextAction'
    | 'startedAt'
    | 'finishedAt'

  @PrimaryKey({ type: 'uuid', defaultRaw: 'gen_random_uuid()' })
  id!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ name: 'subject_kind', type: 'text' })
  subjectKind!: PipelineSubjectKind

  @Property({ name: 'subject_id', type: 'uuid' })
  subjectId!: string

  @Property({ name: 'customer_company_id', type: 'uuid', nullable: true })
  customerCompanyId?: string | null

  @Property({ name: 'customer_person_id', type: 'uuid', nullable: true })
  customerPersonId?: string | null

  @Property({ name: 'prospect_id', type: 'uuid', nullable: true })
  prospectId?: string | null

  @Property({ name: 'strategy_id', type: 'uuid', nullable: true })
  strategyId?: string | null

  @Property({ name: 'last_process', type: 'text' })
  lastProcess!: ProcessKey

  @Property({ name: 'last_step', type: 'text' })
  lastStep!: string

  @Property({ name: 'status', type: 'text' })
  status!: PipelineStatus

  @Property({ name: 'process_instance_id', type: 'uuid', nullable: true })
  processInstanceId?: string | null

  @Property({ name: 'workflow_instance_id', type: 'uuid', nullable: true })
  workflowInstanceId?: string | null

  @Property({ name: 'agent_run_id', type: 'varchar', length: 100, nullable: true })
  agentRunId?: string | null

  @Property({ name: 'agent_id', type: 'varchar', length: 100, nullable: true })
  agentId?: string | null

  @Property({ name: 'on_behalf_of_user_id', type: 'uuid', nullable: true })
  onBehalfOfUserId?: string | null

  @Property({ name: 'match_reason', type: 'jsonb', nullable: true })
  matchReason?: PipelineMatchReason | null

  @Property({ name: 'error_message', type: 'text', nullable: true })
  errorMessage?: string | null

  @Property({ name: 'details', type: 'jsonb', nullable: true })
  details?: PipelineRunDetails | null

  @Property({ name: 'last_draft_band', type: 'text', nullable: true })
  lastDraftBand?: string | null

  @Property({ name: 'last_draft_next_action', type: 'text', nullable: true })
  lastDraftNextAction?: string | null

  @Property({ name: 'started_at', type: Date, nullable: true })
  startedAt?: Date | null

  @Property({ name: 'finished_at', type: Date, nullable: true })
  finishedAt?: Date | null

  @Property({ name: 'created_at', type: Date, onCreate: () => new Date() })
  createdAt: Date = new Date()

  @Property({ name: 'updated_at', type: Date, onCreate: () => new Date(), onUpdate: () => new Date() })
  updatedAt: Date = new Date()

  @Property({ name: 'deleted_at', type: Date, nullable: true })
  deletedAt?: Date | null
}
