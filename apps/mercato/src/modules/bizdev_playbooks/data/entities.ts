import { OptionalProps } from '@mikro-orm/core'
import { Entity, Index, PrimaryKey, Property, Unique } from '@mikro-orm/decorators/legacy'
import type {
  BandThresholds,
  ConditionNode,
  HookChannel,
  HookStatus,
  PublishedFigure,
  StrategyStatus,
  StrategyTrigger,
  StrategyVersionStatus,
  StrategyWeights,
  TargetSeat,
} from './validators'

@Entity({ tableName: 'bizdev_strategies' })
@Index({ name: 'bizdev_strategies_scope_idx', properties: ['tenantId', 'organizationId', 'status'] })
export class BizdevStrategy {
  [OptionalProps]?: 'createdAt' | 'updatedAt' | 'status'

  @PrimaryKey({ type: 'uuid', defaultRaw: 'gen_random_uuid()' })
  id!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ name: 'name', type: 'text' })
  name!: string

  @Property({ name: 'description', type: 'text', nullable: true })
  description?: string | null

  @Property({ name: 'manager_user_id', type: 'uuid', nullable: true })
  managerUserId?: string | null

  @Property({ name: 'status', type: 'text', default: 'active' })
  status: StrategyStatus = 'active'

  @Property({ name: 'current_version_id', type: 'uuid', nullable: true })
  currentVersionId?: string | null

  @Property({ name: 'created_at', type: Date, onCreate: () => new Date() })
  createdAt: Date = new Date()

  @Property({ name: 'updated_at', type: Date, onUpdate: () => new Date() })
  updatedAt: Date = new Date()

  @Property({ name: 'deleted_at', type: Date, nullable: true })
  deletedAt?: Date | null
}

@Entity({ tableName: 'bizdev_strategy_versions' })
@Index({ name: 'bizdev_strategy_versions_scope_idx', properties: ['tenantId', 'organizationId', 'strategyId', 'status'] })
@Unique({ name: 'bizdev_strategy_versions_number_unique', properties: ['strategyId', 'versionNumber'] })
@Index({
  name: 'bizdev_strategy_versions_one_draft',
  expression:
    `create unique index "bizdev_strategy_versions_one_draft" on "bizdev_strategy_versions" ("strategy_id") where "status" = 'draft' and "deleted_at" is null`,
})
@Index({
  name: 'bizdev_strategy_versions_one_published',
  expression:
    `create unique index "bizdev_strategy_versions_one_published" on "bizdev_strategy_versions" ("strategy_id") where "status" = 'published' and "deleted_at" is null`,
})
export class BizdevStrategyVersion {
  [OptionalProps]?:
    | 'createdAt'
    | 'updatedAt'
    | 'status'
    | 'industries'
    | 'geographies'
    | 'targetSeats'
    | 'triggers'
    | 'confidenceThreshold'

  @PrimaryKey({ type: 'uuid', defaultRaw: 'gen_random_uuid()' })
  id!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ name: 'strategy_id', type: 'uuid' })
  strategyId!: string

  @Property({ name: 'version_number', type: 'int' })
  versionNumber!: number

  @Property({ name: 'status', type: 'text', default: 'draft' })
  status: StrategyVersionStatus = 'draft'

  @Property({ name: 'segment', type: 'text', default: '' })
  segment: string = ''

  @Property({ name: 'industries', type: 'text[]' })
  industries: string[] = []

  @Property({ name: 'size_min', type: 'int', nullable: true })
  sizeMin?: number | null

  @Property({ name: 'size_max', type: 'int', nullable: true })
  sizeMax?: number | null

  @Property({ name: 'geographies', type: 'text[]' })
  geographies: string[] = []

  @Property({ name: 'target_seats', type: 'jsonb' })
  targetSeats: TargetSeat[] = []

  @Property({ name: 'triggers', type: 'jsonb' })
  triggers: StrategyTrigger[] = []

  @Property({ name: 'weights', type: 'jsonb' })
  weights!: StrategyWeights

  @Property({ name: 'band_thresholds', type: 'jsonb' })
  bandThresholds!: BandThresholds

  @Property({ name: 'confidence_threshold', type: 'numeric', precision: 3, scale: 2, default: '0.70' })
  confidenceThreshold: string = '0.70'

  @Property({ name: 'content_hash', type: 'text' })
  contentHash!: string

  @Property({ name: 'changelog', type: 'text', nullable: true })
  changelog?: string | null

  @Property({ name: 'published_at', type: Date, nullable: true })
  publishedAt?: Date | null

  @Property({ name: 'published_by_user_id', type: 'uuid', nullable: true })
  publishedByUserId?: string | null

  @Property({ name: 'created_at', type: Date, onCreate: () => new Date() })
  createdAt: Date = new Date()

  @Property({ name: 'updated_at', type: Date, onUpdate: () => new Date() })
  updatedAt: Date = new Date()

  @Property({ name: 'deleted_at', type: Date, nullable: true })
  deletedAt?: Date | null
}

@Entity({ tableName: 'bizdev_hooks' })
@Index({ name: 'bizdev_hooks_scope_idx', properties: ['tenantId', 'organizationId', 'status'] })
@Index({ name: 'bizdev_hooks_strategy_idx', properties: ['tenantId', 'organizationId', 'strategyId'] })
export class BizdevHook {
  [OptionalProps]?:
    | 'createdAt'
    | 'updatedAt'
    | 'status'
    | 'publishedFigures'
    | 'channels'
    | 'priority'

  @PrimaryKey({ type: 'uuid', defaultRaw: 'gen_random_uuid()' })
  id!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ name: 'strategy_id', type: 'uuid', nullable: true })
  strategyId?: string | null

  @Property({ name: 'title', type: 'text' })
  title!: string

  @Property({ name: 'case_summary', type: 'text', nullable: true })
  caseSummary?: string | null

  @Property({ name: 'published_case_url', type: 'text', nullable: true })
  publishedCaseUrl?: string | null

  @Property({ name: 'published_figures', type: 'jsonb' })
  publishedFigures: PublishedFigure[] = []

  @Property({ name: 'message_template', type: 'text', nullable: true })
  messageTemplate?: string | null

  @Property({ name: 'channels', type: 'text[]' })
  channels: HookChannel[] = []

  @Property({ name: 'use_when', type: 'jsonb', nullable: true })
  useWhen?: ConditionNode | null

  @Property({ name: 'dont_use_when', type: 'jsonb', nullable: true })
  dontUseWhen?: ConditionNode | null

  @Property({ name: 'priority', type: 'int', default: 0 })
  priority: number = 0

  @Property({ name: 'status', type: 'text', default: 'draft' })
  status: HookStatus = 'draft'

  @Property({ name: 'went_live_at', type: Date, nullable: true })
  wentLiveAt?: Date | null

  @Property({ name: 'went_live_by_user_id', type: 'uuid', nullable: true })
  wentLiveByUserId?: string | null

  @Property({ name: 'created_at', type: Date, onCreate: () => new Date() })
  createdAt: Date = new Date()

  @Property({ name: 'updated_at', type: Date, onUpdate: () => new Date() })
  updatedAt: Date = new Date()

  @Property({ name: 'deleted_at', type: Date, nullable: true })
  deletedAt?: Date | null
}
