import { Entity, Index, PrimaryKey, Property, Unique } from '@mikro-orm/decorators/legacy'

@Entity({ tableName: 'crm_demo_orders' })
@Index({ properties: ['tenantId', 'organizationId', 'step'] })
@Unique({ properties: ['tenantId', 'organizationId', 'orderNumber'] })
export class CrmDemoOrder {
  @PrimaryKey({ type: 'uuid', defaultRaw: 'gen_random_uuid()' })
  id!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  @Property({ name: 'deal_id', type: 'uuid', nullable: true })
  dealId?: string | null

  @Property({ name: 'company_id', type: 'uuid', nullable: true })
  companyId?: string | null

  @Property({ name: 'person_id', type: 'uuid', nullable: true })
  personId?: string | null

  @Property({ name: 'quote_id', type: 'uuid', nullable: true })
  quoteId?: string | null

  @Property({ name: 'order_number', type: 'integer' })
  orderNumber!: number

  @Property({ name: 'sequence_no', type: 'integer', default: 0 })
  sequenceNo: number = 0

  @Property({ type: 'text', default: 'generated' })
  kind: string = 'generated'

  @Property({ name: 'seed_key', type: 'text', nullable: true })
  seedKey?: string | null

  @Property({ name: 'company_name', type: 'text' })
  companyName!: string

  @Property({ name: 'contact_name', type: 'text' })
  contactName!: string

  @Property({ name: 'contact_email', type: 'text' })
  contactEmail!: string

  @Property({ type: 'text' })
  project!: string

  @Property({ type: 'text' })
  city!: string

  @Property({ type: 'text' })
  subject!: string

  @Property({ name: 'inbound_body', type: 'text' })
  inboundBody!: string

  @Property({ name: 'received_label', type: 'text', nullable: true })
  receivedLabel?: string | null

  @Property({ type: 'json', nullable: true })
  extracted?: Record<string, unknown> | null

  @Property({ type: 'json', nullable: true })
  missing?: string[] | null

  @Property({ name: 'missing_request', type: 'text', nullable: true })
  missingRequest?: string | null

  @Property({ type: 'text', default: 'read' })
  step: string = 'read'

  @Property({ name: 'step_elapsed_ms', type: 'integer', default: 0 })
  stepElapsedMs: number = 0

  @Property({ name: 'step_started_at', type: Date, nullable: true })
  stepStartedAt?: Date | null

  @Property({ name: 'agent_mode', type: 'text', default: 'scripted' })
  agentMode: string = 'scripted'

  @Property({ name: 'agent_note', type: 'text', nullable: true })
  agentNote?: string | null

  @Property({ name: 'agent_pending', type: 'text', nullable: true })
  agentPending?: string | null

  @Property({ type: 'json', nullable: true })
  activity?: Array<Record<string, unknown>> | null

  @Property({ type: 'json', nullable: true })
  calculation?: Record<string, unknown> | null

  @Property({ name: 'rules_version', type: 'integer', nullable: true })
  rulesVersion?: number | null

  @Property({ name: 'quote_number', type: 'text', nullable: true })
  quoteNumber?: string | null

  @Property({ name: 'quote_total', type: 'numeric', precision: 14, scale: 2, nullable: true })
  quoteTotal?: string | null

  @Property({ name: 'quote_created_at', type: Date, nullable: true })
  quoteCreatedAt?: Date | null

  @Property({ name: 'draft_subject', type: 'text', nullable: true })
  draftSubject?: string | null

  @Property({ name: 'draft_body', type: 'text', nullable: true })
  draftBody?: string | null

  @Property({ name: 'draft_ready_at', type: Date, nullable: true })
  draftReadyAt?: Date | null

  @Property({ name: 'sent_subject', type: 'text', nullable: true })
  sentSubject?: string | null

  @Property({ name: 'sent_body', type: 'text', nullable: true })
  sentBody?: string | null

  @Property({ name: 'sent_at', type: Date, nullable: true })
  sentAt?: Date | null

  @Property({ name: 'reply_body', type: 'text', nullable: true })
  replyBody?: string | null

  @Property({ name: 'reply_received_at', type: Date, nullable: true })
  replyReceivedAt?: Date | null

  @Property({ name: 'reply_reviewed_at', type: Date, nullable: true })
  replyReviewedAt?: Date | null

  @Property({ name: 'created_at', type: Date, onCreate: () => new Date() })
  createdAt: Date = new Date()

  @Property({ name: 'updated_at', type: Date, onUpdate: () => new Date() })
  updatedAt: Date = new Date()

  @Property({ name: 'deleted_at', type: Date, nullable: true })
  deletedAt?: Date | null
}

@Entity({ tableName: 'crm_demo_settings' })
@Unique({ properties: ['tenantId', 'organizationId'] })
export class CrmDemoSettings {
  @PrimaryKey({ type: 'uuid', defaultRaw: 'gen_random_uuid()' })
  id!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  @Property({ name: 'pipeline_id', type: 'uuid', nullable: true })
  pipelineId?: string | null

  @Property({ name: 'stage_ids', type: 'json', nullable: true })
  stageIds?: Record<string, string> | null

  @Property({ name: 'customer_map', type: 'json', nullable: true })
  customerMap?: Record<string, { companyId: string; personId: string }> | null

  @Property({ name: 'pricing_rules', type: 'json', nullable: true })
  pricingRules?: Record<string, unknown> | null

  @Property({ name: 'rules_version', type: 'integer', default: 1 })
  rulesVersion: number = 1

  @Property({ name: 'agent_mode', type: 'text', default: 'scripted' })
  agentMode: string = 'scripted'

  @Property({ type: 'boolean', default: false })
  paused: boolean = false

  @Property({ name: 'next_order_number', type: 'integer', default: 1048 })
  nextOrderNumber: number = 1048

  @Property({ name: 'sequence_counter', type: 'integer', default: 0 })
  sequenceCounter: number = 0

  @Property({ type: 'json', nullable: true })
  integrations?: Record<string, unknown> | null

  @Property({ type: 'json', nullable: true })
  permissions?: Record<string, unknown> | null

  @Property({ name: 'priority_view', type: 'boolean', default: false })
  priorityView: boolean = false

  @Property({ name: 'workflow_draft_id', type: 'uuid', nullable: true })
  workflowDraftId?: string | null

  @Property({ name: 'workflow_ids', type: 'json', nullable: true })
  workflowIds?: Record<string, string> | null

  @Property({ name: 'highlight_rule', type: 'text', nullable: true })
  highlightRule?: string | null

  @Property({ name: 'created_at', type: Date, onCreate: () => new Date() })
  createdAt: Date = new Date()

  @Property({ name: 'updated_at', type: Date, onUpdate: () => new Date() })
  updatedAt: Date = new Date()
}
