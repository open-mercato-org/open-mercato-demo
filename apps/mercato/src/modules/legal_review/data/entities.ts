import { Entity, Index, PrimaryKey, Property } from '@mikro-orm/decorators/legacy'

/**
 * A legal review request for one document (an NDA in the example flow).
 *
 * `documentId` is a plain foreign-key id into the Documents module — there is
 * deliberately no ORM relation across modules.
 */
@Entity({ tableName: 'legal_review_matters' })
@Index({ name: 'legal_review_matters_scope_idx', properties: ['tenantId', 'organizationId', 'deletedAt'] })
@Index({ name: 'legal_review_matters_document_idx', properties: ['tenantId', 'organizationId', 'documentId'] })
@Index({ name: 'legal_review_matters_case_idx', properties: ['tenantId', 'organizationId', 'caseId'] })
export class LegalMatter {
  @PrimaryKey({ type: 'uuid', defaultRaw: 'gen_random_uuid()' })
  id!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ name: 'document_id', type: 'uuid' })
  documentId!: string

  @Property({ name: 'case_id', type: 'uuid', nullable: true })
  caseId?: string | null

  @Property({ type: 'text' })
  reference!: string

  @Property({ type: 'text' })
  counterparty!: string

  @Property({ type: 'text', nullable: true })
  purpose?: string | null

  @Property({ type: 'text', nullable: true })
  jurisdiction?: string | null

  @Property({ name: 'agreement_type', type: 'text', default: 'mutual_nda' })
  agreementType: string = 'mutual_nda'

  @Property({ type: 'text', default: 'counterparty' })
  paper: string = 'counterparty'

  @Property({ name: 'requested_by_user_id', type: 'uuid', nullable: true })
  requestedByUserId?: string | null

  @Property({ name: 'assignee_user_id', type: 'uuid', nullable: true })
  assigneeUserId?: string | null

  @Property({ type: 'text', default: 'requested' })
  stage: string = 'requested'

  @Property({ name: 'due_at', type: Date, nullable: true })
  dueAt?: Date | null

  @Property({ name: 'created_at', type: Date, onCreate: () => new Date() })
  createdAt: Date = new Date()

  @Property({ name: 'updated_at', type: Date, onUpdate: () => new Date() })
  updatedAt: Date = new Date()

  @Property({ name: 'deleted_at', type: Date, nullable: true })
  deletedAt?: Date | null
}

/**
 * A legal case for one client (a CRM company). Documents are attached as legal
 * matters (`LegalMatter.caseId`), each with its own AI review.
 *
 * `clientCompanyId` and `sourceInteractionId` are plain FK ids into the CRM
 * (`customer_entities`, `customer_interactions`); `clientName` is a snapshot.
 */
@Entity({ tableName: 'legal_review_cases' })
@Index({ name: 'legal_review_cases_scope_idx', properties: ['tenantId', 'organizationId', 'deletedAt'] })
@Index({ name: 'legal_review_cases_client_idx', properties: ['tenantId', 'organizationId', 'clientCompanyId'] })
@Index({ name: 'legal_review_cases_interaction_idx', properties: ['tenantId', 'organizationId', 'sourceInteractionId'] })
export class LegalCase {
  @PrimaryKey({ type: 'uuid', defaultRaw: 'gen_random_uuid()' })
  id!: string

  @Property({ name: 'organization_id', type: 'uuid' })
  organizationId!: string

  @Property({ name: 'tenant_id', type: 'uuid' })
  tenantId!: string

  @Property({ type: 'text' })
  reference!: string

  @Property({ type: 'text' })
  title!: string

  @Property({ type: 'text', nullable: true })
  description?: string | null

  @Property({ name: 'client_company_id', type: 'uuid' })
  clientCompanyId!: string

  @Property({ name: 'client_name', type: 'text' })
  clientName!: string

  @Property({ name: 'responsible_user_id', type: 'uuid', nullable: true })
  responsibleUserId?: string | null

  @Property({ name: 'practice_area', type: 'text', default: 'commercial' })
  practiceArea: string = 'commercial'

  @Property({ type: 'text', default: 'intake' })
  status: string = 'intake'

  @Property({ name: 'source_interaction_id', type: 'uuid', nullable: true })
  sourceInteractionId?: string | null

  @Property({ name: 'due_at', type: Date, nullable: true })
  dueAt?: Date | null

  @Property({ name: 'created_at', type: Date, onCreate: () => new Date() })
  createdAt: Date = new Date()

  @Property({ name: 'updated_at', type: Date, onUpdate: () => new Date() })
  updatedAt: Date = new Date()

  @Property({ name: 'deleted_at', type: Date, nullable: true })
  deletedAt?: Date | null
}
