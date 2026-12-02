import { z } from 'zod'

export const LEGAL_MATTER_STAGES = ['requested', 'review', 'released', 'signing'] as const
export const LEGAL_AGREEMENT_TYPES = ['mutual_nda', 'one_way_nda', 'other'] as const
export const LEGAL_PAPER_SIDES = ['ours', 'counterparty'] as const

export const legalMatterStageSchema = z.enum(LEGAL_MATTER_STAGES)
export const legalAgreementTypeSchema = z.enum(LEGAL_AGREEMENT_TYPES)
export const legalPaperSchema = z.enum(LEGAL_PAPER_SIDES)

export type LegalMatterStage = z.infer<typeof legalMatterStageSchema>
export type LegalAgreementType = z.infer<typeof legalAgreementTypeSchema>
export type LegalPaper = z.infer<typeof legalPaperSchema>

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => (value && value.length > 0 ? value : null))

const jurisdictionSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z]{2}$/, 'Jurisdiction must be a two-letter country code')
  .transform((value) => value.toUpperCase())
  .nullish()

const dueAtSchema = z
  .union([z.string().datetime({ offset: true }), z.date()])
  .nullish()
  .transform((value) => (value == null ? null : value instanceof Date ? value : new Date(value)))

export const legalMatterCreateSchema = z.object({
  documentId: z.string().uuid(),
  caseId: z.string().uuid().nullish(),
  reference: z.string().trim().min(1).max(64),
  counterparty: z.string().trim().min(1).max(200),
  purpose: optionalText(500),
  jurisdiction: jurisdictionSchema,
  agreementType: legalAgreementTypeSchema.default('mutual_nda'),
  paper: legalPaperSchema.default('counterparty'),
  requestedByUserId: z.string().uuid().nullish(),
  assigneeUserId: z.string().uuid().nullish(),
  stage: legalMatterStageSchema.default('requested'),
  dueAt: dueAtSchema,
})

export const legalMatterUpdateSchema = z.object({
  id: z.string().uuid(),
  reference: z.string().trim().min(1).max(64).optional(),
  counterparty: z.string().trim().min(1).max(200).optional(),
  purpose: optionalText(500).optional(),
  jurisdiction: jurisdictionSchema.optional(),
  agreementType: legalAgreementTypeSchema.optional(),
  paper: legalPaperSchema.optional(),
  requestedByUserId: z.string().uuid().nullish(),
  assigneeUserId: z.string().uuid().nullish(),
  stage: legalMatterStageSchema.optional(),
  dueAt: dueAtSchema.optional(),
})

export const legalMatterListQuerySchema = z
  .object({
    id: z.string().uuid().optional(),
    ids: z.string().optional(),
    documentId: z.string().uuid().optional(),
    caseId: z.string().uuid().optional(),
    stage: legalMatterStageSchema.optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(50),
    sortField: z.string().optional(),
    sortDir: z.enum(['asc', 'desc']).optional(),
  })
  .passthrough()

/** Input of the workflow-safe `legal_review.matter.release` command. */
export const legalMatterReleaseSchema = z.object({
  matterId: z.string().uuid(),
})

export type LegalMatterCreateInput = z.infer<typeof legalMatterCreateSchema>
export type LegalMatterUpdateInput = z.infer<typeof legalMatterUpdateSchema>
export type LegalMatterListQuery = z.infer<typeof legalMatterListQuerySchema>
export type LegalMatterReleaseInput = z.infer<typeof legalMatterReleaseSchema>

export const legalMatterItemSchema = z.object({
  id: z.string().uuid(),
  documentId: z.string().uuid(),
  caseId: z.string().uuid().nullable(),
  reference: z.string(),
  counterparty: z.string(),
  purpose: z.string().nullable(),
  jurisdiction: z.string().nullable(),
  agreementType: legalAgreementTypeSchema,
  paper: legalPaperSchema,
  requestedByUserId: z.string().uuid().nullable(),
  assigneeUserId: z.string().uuid().nullable(),
  requestedByLabel: z.string().nullable(),
  assigneeLabel: z.string().nullable(),
  stage: legalMatterStageSchema,
  dueAt: z.string().nullable(),
  organizationId: z.string().uuid(),
  createdAt: z.string().nullable(),
  updatedAt: z.string().nullable(),
})

export type LegalMatterItem = z.infer<typeof legalMatterItemSchema>

export const LEGAL_CASE_STATUSES = ['intake', 'in_progress', 'in_review', 'closed'] as const
export const LEGAL_PRACTICE_AREAS = ['commercial', 'corporate', 'employment', 'ip', 'litigation', 'other'] as const

export const legalCaseStatusSchema = z.enum(LEGAL_CASE_STATUSES)
export const legalPracticeAreaSchema = z.enum(LEGAL_PRACTICE_AREAS)

export type LegalCaseStatus = z.infer<typeof legalCaseStatusSchema>
export type LegalPracticeArea = z.infer<typeof legalPracticeAreaSchema>

const scopeFields = {
  tenantId: z.string().uuid(),
  organizationId: z.string().uuid(),
}

const caseReferenceSchema = z.string().trim().min(1).max(64)
const caseTitleSchema = z.string().trim().min(1).max(200)

export const legalCaseCreateSchema = z.object({
  ...scopeFields,
  reference: caseReferenceSchema,
  title: caseTitleSchema,
  description: optionalText(4000),
  clientCompanyId: z.string().uuid(),
  responsibleUserId: z.string().uuid().nullish(),
  practiceArea: legalPracticeAreaSchema.default('commercial'),
  status: legalCaseStatusSchema.default('intake'),
  sourceInteractionId: z.string().uuid().nullish(),
  dueAt: dueAtSchema,
})

export const legalCaseUpdateSchema = z.object({
  ...scopeFields,
  id: z.string().uuid(),
  reference: caseReferenceSchema.optional(),
  title: caseTitleSchema.optional(),
  description: optionalText(4000).optional(),
  clientCompanyId: z.string().uuid().optional(),
  responsibleUserId: z.string().uuid().nullish(),
  practiceArea: legalPracticeAreaSchema.optional(),
  status: legalCaseStatusSchema.optional(),
  sourceInteractionId: z.string().uuid().nullish(),
  dueAt: dueAtSchema.optional(),
})

export const legalCaseListQuerySchema = z
  .object({
    id: z.string().uuid().optional(),
    ids: z.string().optional(),
    clientCompanyId: z.string().uuid().optional(),
    sourceInteractionId: z.string().uuid().optional(),
    status: legalCaseStatusSchema.optional(),
    search: z.string().trim().max(200).optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(50),
    sortField: z.string().optional(),
    sortDir: z.enum(['asc', 'desc']).optional(),
  })
  .passthrough()

/** Attaches a document to a case by creating a legal matter linked to it. */
export const legalCaseAttachDocumentSchema = z.object({
  ...scopeFields,
  caseId: z.string().uuid(),
  documentId: z.string().uuid(),
  reference: z.string().trim().min(1).max(64).optional(),
  purpose: optionalText(500),
  jurisdiction: jurisdictionSchema,
  agreementType: legalAgreementTypeSchema.default('mutual_nda'),
  paper: legalPaperSchema.default('counterparty'),
  requestedByUserId: z.string().uuid().nullish(),
  assigneeUserId: z.string().uuid().nullish(),
  dueAt: dueAtSchema,
})

export const legalMatterStartReviewSchema = z.object({
  ...scopeFields,
  matterId: z.string().uuid(),
})

export type LegalCaseCreateInput = z.infer<typeof legalCaseCreateSchema>
export type LegalCaseUpdateInput = z.infer<typeof legalCaseUpdateSchema>
export type LegalCaseListQuery = z.infer<typeof legalCaseListQuerySchema>
export type LegalCaseAttachDocumentInput = z.infer<typeof legalCaseAttachDocumentSchema>
export type LegalMatterStartReviewInput = z.infer<typeof legalMatterStartReviewSchema>

export const legalCaseItemSchema = z.object({
  id: z.string().uuid(),
  reference: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  clientCompanyId: z.string().uuid(),
  clientName: z.string(),
  responsibleUserId: z.string().uuid().nullable(),
  responsibleLabel: z.string().nullable(),
  practiceArea: legalPracticeAreaSchema,
  status: legalCaseStatusSchema,
  sourceInteractionId: z.string().uuid().nullable(),
  dueAt: z.string().nullable(),
  organizationId: z.string().uuid(),
  createdAt: z.string().nullable(),
  updatedAt: z.string().nullable(),
})

export type LegalCaseItem = z.infer<typeof legalCaseItemSchema>

export const legalCaseDocumentItemSchema = z.object({
  matterId: z.string().uuid(),
  documentId: z.string().uuid(),
  documentTitle: z.string().nullable(),
  reference: z.string(),
  stage: legalMatterStageSchema,
  reviewedAt: z.string().nullable(),
  openFindings: z.object({ blocking: z.number(), warning: z.number(), info: z.number() }),
  decidedFindings: z.number(),
  updatedAt: z.string().nullable(),
})

export type LegalCaseDocumentItem = z.infer<typeof legalCaseDocumentItemSchema>
