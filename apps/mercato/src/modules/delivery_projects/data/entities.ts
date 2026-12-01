import { OptionalProps } from '@mikro-orm/core'
import { Entity, Index, PrimaryKey, Property } from '@mikro-orm/decorators/legacy'
import type { MemberRole, MilestoneStatus, ProjectStatus } from './constants'

export type MilestoneTemplateItem = {
  title: string
  offsetDays: number
  sequence: number
}

@Entity({ tableName: 'delivery_lead_links' })
@Index({ name: 'delivery_lead_links_prospect_idx', properties: ['organizationId', 'prospectId'] })
@Index({ name: 'delivery_lead_links_touch_idx', properties: ['organizationId', 'touchId'] })
@Index({
  name: 'delivery_lead_links_deal_unique',
  expression:
    'create unique index "delivery_lead_links_deal_unique" on "delivery_lead_links" ("organization_id", "deal_id") where "deleted_at" is null',
})
export class DeliveryLeadLink {
  [OptionalProps]?: 'createdAt' | 'updatedAt' | 'deletedAt'

  @PrimaryKey({ type: 'uuid', defaultRaw: 'gen_random_uuid()' })
  id!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ name: 'deal_id', type: 'uuid' })
  dealId!: string

  @Property({ name: 'prospect_id', type: 'uuid', nullable: true })
  prospectId?: string | null

  @Property({ name: 'touch_id', type: 'uuid', nullable: true })
  touchId?: string | null

  @Property({ name: 'created_at', type: Date, onCreate: () => new Date() })
  createdAt: Date = new Date()

  @Property({ name: 'updated_at', type: Date, onCreate: () => new Date(), onUpdate: () => new Date() })
  updatedAt: Date = new Date()

  @Property({ name: 'deleted_at', type: Date, nullable: true })
  deletedAt?: Date | null
}

@Entity({ tableName: 'delivery_projects' })
@Index({ name: 'delivery_projects_company_idx', properties: ['organizationId', 'customerCompanyId'] })
@Index({ name: 'delivery_projects_status_idx', properties: ['organizationId', 'status'] })
@Index({
  name: 'delivery_projects_deal_unique',
  expression:
    'create unique index "delivery_projects_deal_unique" on "delivery_projects" ("organization_id", "deal_id") where "deleted_at" is null and "deal_id" is not null',
})
export class DeliveryProject {
  [OptionalProps]?: 'createdAt' | 'updatedAt' | 'deletedAt' | 'status'

  @PrimaryKey({ type: 'uuid', defaultRaw: 'gen_random_uuid()' })
  id!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ name: 'name', type: 'varchar', length: 200 })
  name!: string

  @Property({ name: 'deal_id', type: 'uuid', nullable: true })
  dealId?: string | null

  @Property({ name: 'customer_company_id', type: 'uuid', nullable: true })
  customerCompanyId?: string | null

  @Property({ name: 'customer_person_id', type: 'uuid', nullable: true })
  customerPersonId?: string | null

  @Property({ name: 'owner_user_id', type: 'uuid', nullable: true })
  ownerUserId?: string | null

  @Property({ name: 'status', type: 'text', default: 'planned' })
  status: ProjectStatus = 'planned'

  @Property({ name: 'start_date', type: 'date', nullable: true })
  startDate?: string | null

  @Property({ name: 'end_date', type: 'date', nullable: true })
  endDate?: string | null

  @Property({ name: 'description', type: 'varchar', length: 2000, nullable: true })
  description?: string | null

  @Property({ name: 'created_at', type: Date, onCreate: () => new Date() })
  createdAt: Date = new Date()

  @Property({ name: 'updated_at', type: Date, onCreate: () => new Date(), onUpdate: () => new Date() })
  updatedAt: Date = new Date()

  @Property({ name: 'deleted_at', type: Date, nullable: true })
  deletedAt?: Date | null
}

@Entity({ tableName: 'delivery_project_members' })
@Index({ name: 'delivery_project_members_project_idx', properties: ['organizationId', 'projectId'] })
@Index({ name: 'delivery_project_members_user_idx', properties: ['organizationId', 'userId'] })
@Index({
  name: 'delivery_project_members_unique',
  expression:
    'create unique index "delivery_project_members_unique" on "delivery_project_members" ("project_id", "user_id") where "deleted_at" is null',
})
export class DeliveryProjectMember {
  [OptionalProps]?: 'createdAt' | 'updatedAt' | 'deletedAt' | 'role'

  @PrimaryKey({ type: 'uuid', defaultRaw: 'gen_random_uuid()' })
  id!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ name: 'project_id', type: 'uuid' })
  projectId!: string

  @Property({ name: 'user_id', type: 'uuid' })
  userId!: string

  @Property({ name: 'role', type: 'text', default: 'member' })
  role: MemberRole = 'member'

  @Property({ name: 'created_at', type: Date, onCreate: () => new Date() })
  createdAt: Date = new Date()

  @Property({ name: 'updated_at', type: Date, onCreate: () => new Date(), onUpdate: () => new Date() })
  updatedAt: Date = new Date()

  @Property({ name: 'deleted_at', type: Date, nullable: true })
  deletedAt?: Date | null
}

@Entity({ tableName: 'delivery_project_milestones' })
@Index({ name: 'delivery_project_milestones_project_idx', properties: ['organizationId', 'projectId', 'sequence'] })
@Index({ name: 'delivery_project_milestones_due_idx', properties: ['organizationId', 'status', 'dueDate'] })
export class DeliveryProjectMilestone {
  [OptionalProps]?: 'createdAt' | 'updatedAt' | 'deletedAt' | 'status' | 'sequence'

  @PrimaryKey({ type: 'uuid', defaultRaw: 'gen_random_uuid()' })
  id!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ name: 'project_id', type: 'uuid' })
  projectId!: string

  @Property({ name: 'title', type: 'varchar', length: 200 })
  title!: string

  @Property({ name: 'sequence', type: 'int', default: 0 })
  sequence: number = 0

  @Property({ name: 'due_date', type: 'date', nullable: true })
  dueDate?: string | null

  @Property({ name: 'status', type: 'text', default: 'open' })
  status: MilestoneStatus = 'open'

  @Property({ name: 'completed_at', type: Date, nullable: true })
  completedAt?: Date | null

  @Property({ name: 'completed_by_user_id', type: 'uuid', nullable: true })
  completedByUserId?: string | null

  @Property({ name: 'created_at', type: Date, onCreate: () => new Date() })
  createdAt: Date = new Date()

  @Property({ name: 'updated_at', type: Date, onCreate: () => new Date(), onUpdate: () => new Date() })
  updatedAt: Date = new Date()

  @Property({ name: 'deleted_at', type: Date, nullable: true })
  deletedAt?: Date | null
}

@Entity({ tableName: 'delivery_milestone_templates' })
@Index({ name: 'delivery_milestone_templates_default_idx', properties: ['organizationId', 'isDefault'] })
export class DeliveryMilestoneTemplate {
  [OptionalProps]?: 'createdAt' | 'updatedAt' | 'deletedAt' | 'isDefault'

  @PrimaryKey({ type: 'uuid', defaultRaw: 'gen_random_uuid()' })
  id!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ name: 'name', type: 'varchar', length: 200 })
  name!: string

  @Property({ name: 'is_default', type: 'boolean', default: false })
  isDefault: boolean = false

  @Property({ name: 'items', type: 'json' })
  items!: MilestoneTemplateItem[]

  @Property({ name: 'created_at', type: Date, onCreate: () => new Date() })
  createdAt: Date = new Date()

  @Property({ name: 'updated_at', type: Date, onCreate: () => new Date(), onUpdate: () => new Date() })
  updatedAt: Date = new Date()

  @Property({ name: 'deleted_at', type: Date, nullable: true })
  deletedAt?: Date | null
}
