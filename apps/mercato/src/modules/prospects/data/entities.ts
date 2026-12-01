import { OptionalProps } from '@mikro-orm/core'
import { Entity, Index, PrimaryKey, Property } from '@mikro-orm/decorators/legacy'
import type {
  Band,
  CompanySource,
  ConnectionSource,
  ConnectionStrength,
  FactStatus,
  NextAction,
  OutreachState,
  RecordOrigin,
  ResearchStatus,
  SeatRole,
  WarmthLevel,
} from './constants'
import type { ScoreBreakdown } from '../lib/scorer'

@Entity({ tableName: 'prospect_company_profiles' })
@Index({ name: 'prospect_company_profiles_strategy_idx', properties: ['organizationId', 'strategyId'] })
@Index({
  name: 'prospect_company_profiles_company_strategy_unique',
  expression:
    'create unique index "prospect_company_profiles_company_strategy_unique" on "prospect_company_profiles" ("organization_id", "customer_company_id", "strategy_id") where "deleted_at" is null',
})
export class ProspectCompanyProfile {
  [OptionalProps]?: 'createdAt' | 'updatedAt' | 'deletedAt' | 'researchStatus'

  @PrimaryKey({ type: 'uuid', defaultRaw: 'gen_random_uuid()' })
  id!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ name: 'customer_company_id', type: 'uuid' })
  customerCompanyId!: string

  @Property({ name: 'strategy_id', type: 'uuid' })
  strategyId!: string

  @Property({ name: 'source', type: 'text' })
  source!: CompanySource

  @Property({ name: 'discovery_reason', type: 'text', nullable: true })
  discoveryReason?: string | null

  @Property({ name: 'agent_run_id', type: 'varchar', length: 100, nullable: true })
  agentRunId?: string | null

  @Property({ name: 'research_status', type: 'text', default: 'pending' })
  researchStatus: ResearchStatus = 'pending'

  @Property({ name: 'last_researched_at', type: Date, nullable: true })
  lastResearchedAt?: Date | null

  @Property({ name: 'notes', type: 'text', nullable: true })
  notes?: string | null

  @Property({ name: 'created_by_user_id', type: 'uuid', nullable: true })
  createdByUserId?: string | null

  @Property({ name: 'created_at', type: Date, onCreate: () => new Date() })
  createdAt: Date = new Date()

  @Property({ name: 'updated_at', type: Date, onCreate: () => new Date(), onUpdate: () => new Date() })
  updatedAt: Date = new Date()

  @Property({ name: 'deleted_at', type: Date, nullable: true })
  deletedAt?: Date | null
}

@Entity({ tableName: 'prospect_company_facts' })
@Index({ name: 'prospect_company_facts_company_key_status_idx', properties: ['organizationId', 'customerCompanyId', 'key', 'status'] })
@Index({ name: 'prospect_company_facts_status_idx', properties: ['organizationId', 'status'] })
export class ProspectCompanyFact {
  [OptionalProps]?: 'createdAt' | 'updatedAt' | 'deletedAt'

  @PrimaryKey({ type: 'uuid', defaultRaw: 'gen_random_uuid()' })
  id!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ name: 'customer_company_id', type: 'uuid' })
  customerCompanyId!: string

  @Property({ name: 'strategy_id', type: 'uuid', nullable: true })
  strategyId?: string | null

  @Property({ name: 'key', type: 'varchar', length: 120 })
  key!: string

  @Property({ name: 'value', type: 'text' })
  value!: string

  @Property({ name: 'source_url', type: 'text' })
  sourceUrl!: string

  @Property({ name: 'observed_at', type: 'date' })
  observedAt!: string

  @Property({ name: 'confidence', type: 'float', nullable: true })
  confidence?: number | null

  @Property({ name: 'status', type: 'text' })
  status!: FactStatus

  @Property({ name: 'origin', type: 'text' })
  origin!: RecordOrigin

  @Property({ name: 'agent_run_id', type: 'varchar', length: 100, nullable: true })
  agentRunId?: string | null

  @Property({ name: 'recorded_by_user_id', type: 'uuid', nullable: true })
  recordedByUserId?: string | null

  @Property({ name: 'confirmed_by_user_id', type: 'uuid', nullable: true })
  confirmedByUserId?: string | null

  @Property({ name: 'confirmed_at', type: Date, nullable: true })
  confirmedAt?: Date | null

  @Property({ name: 'rejected_by_user_id', type: 'uuid', nullable: true })
  rejectedByUserId?: string | null

  @Property({ name: 'rejected_at', type: Date, nullable: true })
  rejectedAt?: Date | null

  @Property({ name: 'rejected_reason', type: 'text', nullable: true })
  rejectedReason?: string | null

  @Property({ name: 'superseded_by_fact_id', type: 'uuid', nullable: true })
  supersededByFactId?: string | null

  @Property({ name: 'created_at', type: Date, onCreate: () => new Date() })
  createdAt: Date = new Date()

  @Property({ name: 'updated_at', type: Date, onCreate: () => new Date(), onUpdate: () => new Date() })
  updatedAt: Date = new Date()

  @Property({ name: 'deleted_at', type: Date, nullable: true })
  deletedAt?: Date | null
}

@Entity({ tableName: 'prospect_seats' })
@Index({ name: 'prospect_seats_company_strategy_idx', properties: ['organizationId', 'customerCompanyId', 'strategyId'] })
@Index({ name: 'prospect_seats_person_idx', properties: ['organizationId', 'customerPersonId'] })
@Index({
  name: 'prospect_seats_rank_unique',
  expression:
    'create unique index "prospect_seats_rank_unique" on "prospect_seats" ("organization_id", "customer_company_id", "strategy_id", "rank") where "deleted_at" is null',
})
@Index({
  name: 'prospect_seats_person_unique',
  expression:
    'create unique index "prospect_seats_person_unique" on "prospect_seats" ("organization_id", "customer_company_id", "strategy_id", "customer_person_id") where "deleted_at" is null',
})
export class ProspectSeat {
  [OptionalProps]?: 'createdAt' | 'updatedAt' | 'deletedAt'

  @PrimaryKey({ type: 'uuid', defaultRaw: 'gen_random_uuid()' })
  id!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ name: 'customer_company_id', type: 'uuid' })
  customerCompanyId!: string

  @Property({ name: 'strategy_id', type: 'uuid' })
  strategyId!: string

  @Property({ name: 'customer_person_id', type: 'uuid' })
  customerPersonId!: string

  @Property({ name: 'rank', type: 'smallint' })
  rank!: number

  @Property({ name: 'role', type: 'text' })
  role!: SeatRole

  @Property({ name: 'seat_title', type: 'varchar', length: 200 })
  seatTitle!: string

  @Property({ name: 'rationale', type: 'text', nullable: true })
  rationale?: string | null

  @Property({ name: 'source_url', type: 'text', nullable: true })
  sourceUrl?: string | null

  @Property({ name: 'origin', type: 'text' })
  origin!: RecordOrigin

  @Property({ name: 'agent_run_id', type: 'varchar', length: 100, nullable: true })
  agentRunId?: string | null

  @Property({ name: 'created_at', type: Date, onCreate: () => new Date() })
  createdAt: Date = new Date()

  @Property({ name: 'updated_at', type: Date, onCreate: () => new Date(), onUpdate: () => new Date() })
  updatedAt: Date = new Date()

  @Property({ name: 'deleted_at', type: Date, nullable: true })
  deletedAt?: Date | null
}

@Entity({ tableName: 'prospect_team_connections' })
@Index({ name: 'prospect_team_connections_user_idx', properties: ['organizationId', 'userId'] })
@Index({ name: 'prospect_team_connections_person_idx', properties: ['organizationId', 'customerPersonId'] })
@Index({ name: 'prospect_team_connections_url_key_idx', properties: ['organizationId', 'profileUrlKey'] })
@Index({ name: 'prospect_team_connections_name_key_idx', properties: ['organizationId', 'nameCompanyKey'] })
@Index({
  name: 'prospect_team_connections_user_url_unique',
  expression:
    'create unique index "prospect_team_connections_user_url_unique" on "prospect_team_connections" ("organization_id", "user_id", "profile_url_key") where "deleted_at" is null and "profile_url_key" is not null',
})
export class ProspectTeamConnection {
  [OptionalProps]?: 'createdAt' | 'updatedAt' | 'deletedAt'

  @PrimaryKey({ type: 'uuid', defaultRaw: 'gen_random_uuid()' })
  id!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ name: 'user_id', type: 'uuid' })
  userId!: string

  @Property({ name: 'customer_person_id', type: 'uuid', nullable: true })
  customerPersonId?: string | null

  @Property({ name: 'full_name', type: 'text' })
  fullName!: string

  @Property({ name: 'company_name', type: 'text', nullable: true })
  companyName?: string | null

  @Property({ name: 'position', type: 'text', nullable: true })
  position?: string | null

  @Property({ name: 'profile_url', type: 'text', nullable: true })
  profileUrl?: string | null

  @Property({ name: 'profile_url_key', type: 'varchar', length: 64, nullable: true })
  profileUrlKey?: string | null

  @Property({ name: 'name_company_key', type: 'varchar', length: 64, nullable: true })
  nameCompanyKey?: string | null

  @Property({ name: 'strength', type: 'text' })
  strength!: ConnectionStrength

  @Property({ name: 'source', type: 'text' })
  source!: ConnectionSource

  @Property({ name: 'connected_on', type: 'date', nullable: true })
  connectedOn?: string | null

  @Property({ name: 'matched_at', type: Date, nullable: true })
  matchedAt?: Date | null

  @Property({ name: 'created_at', type: Date, onCreate: () => new Date() })
  createdAt: Date = new Date()

  @Property({ name: 'updated_at', type: Date, onCreate: () => new Date(), onUpdate: () => new Date() })
  updatedAt: Date = new Date()

  @Property({ name: 'deleted_at', type: Date, nullable: true })
  deletedAt?: Date | null
}

@Entity({ tableName: 'prospects' })
@Index({ name: 'prospects_owner_idx', properties: ['organizationId', 'ownerUserId'] })
@Index({ name: 'prospects_operator_idx', properties: ['organizationId', 'operatorUserId'] })
@Index({ name: 'prospects_strategy_idx', properties: ['organizationId', 'strategyId'] })
@Index({ name: 'prospects_company_idx', properties: ['organizationId', 'customerCompanyId'] })
@Index({
  name: 'prospects_person_strategy_unique',
  expression:
    'create unique index "prospects_person_strategy_unique" on "prospects" ("organization_id", "customer_person_id", "strategy_id") where "deleted_at" is null',
})
export class Prospect {
  [OptionalProps]?: 'createdAt' | 'updatedAt' | 'deletedAt' | 'outreachState'

  @PrimaryKey({ type: 'uuid', defaultRaw: 'gen_random_uuid()' })
  id!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ name: 'customer_person_id', type: 'uuid' })
  customerPersonId!: string

  @Property({ name: 'customer_company_id', type: 'uuid' })
  customerCompanyId!: string

  @Property({ name: 'strategy_id', type: 'uuid' })
  strategyId!: string

  @Property({ name: 'strategy_version_id', type: 'uuid', nullable: true })
  strategyVersionId?: string | null

  @Property({ name: 'owner_user_id', type: 'uuid', nullable: true })
  ownerUserId?: string | null

  @Property({ name: 'operator_user_id', type: 'uuid', nullable: true })
  operatorUserId?: string | null

  @Property({ name: 'warmth_level', type: 'text', nullable: true })
  warmthLevel?: WarmthLevel | null

  @Property({ name: 'fit_score', type: 'smallint', nullable: true })
  fitScore?: number | null

  @Property({ name: 'warmth_score', type: 'smallint', nullable: true })
  warmthScore?: number | null

  @Property({ name: 'timing_score', type: 'smallint', nullable: true })
  timingScore?: number | null

  @Property({ name: 'weighted_score', type: 'smallint', nullable: true })
  weightedScore?: number | null

  @Property({ name: 'band', type: 'text', nullable: true })
  band?: Band | null

  @Property({ name: 'next_action', type: 'text', nullable: true })
  nextAction?: NextAction | null

  @Property({ name: 'intro_user_id', type: 'uuid', nullable: true })
  introUserId?: string | null

  @Property({ name: 'score_breakdown', type: 'jsonb', nullable: true })
  scoreBreakdown?: ScoreBreakdown | null

  @Property({ name: 'outreach_state', type: 'text', default: 'active' })
  outreachState: OutreachState = 'active'

  @Property({ name: 'scored_at', type: Date, nullable: true })
  scoredAt?: Date | null

  @Property({ name: 'created_at', type: Date, onCreate: () => new Date() })
  createdAt: Date = new Date()

  @Property({ name: 'updated_at', type: Date, onCreate: () => new Date(), onUpdate: () => new Date() })
  updatedAt: Date = new Date()

  @Property({ name: 'deleted_at', type: Date, nullable: true })
  deletedAt?: Date | null
}
