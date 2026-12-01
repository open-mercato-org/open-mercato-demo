import { z } from 'zod'
import {
  DESCRIPTION_MAX_LENGTH,
  MEMBER_ROLES,
  MILESTONE_STATUSES,
  NAME_MAX_LENGTH,
  OFFSET_DAYS_MAX,
  PROJECT_STATUSES,
  SEQUENCE_MAX,
  TEMPLATE_ITEMS_MAX,
} from './constants'

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/

export const dateOnlySchema = z
  .string()
  .trim()
  .regex(DATE_ONLY_PATTERN, 'delivery_projects.errors.invalidDate')
  .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)), 'delivery_projects.errors.invalidDate')

const nameSchema = z.string().trim().min(1, 'delivery_projects.errors.nameRequired').max(NAME_MAX_LENGTH, 'delivery_projects.errors.nameTooLong')
const titleSchema = z.string().trim().min(1, 'delivery_projects.errors.titleRequired').max(NAME_MAX_LENGTH, 'delivery_projects.errors.titleTooLong')
const descriptionSchema = z.string().trim().max(DESCRIPTION_MAX_LENGTH, 'delivery_projects.errors.descriptionTooLong')
const sequenceSchema = z.coerce.number().int().min(0).max(SEQUENCE_MAX)
const optionalUuid = z.string().uuid().nullable().optional()

export const idSchema = z.object({ id: z.string().uuid() })
export type IdInput = z.infer<typeof idSchema>

export const projectCreateSchema = z.object({
  id: z.string().uuid().optional(),
  name: nameSchema,
  dealId: optionalUuid,
  customerCompanyId: optionalUuid,
  customerPersonId: optionalUuid,
  ownerUserId: optionalUuid,
  status: z.enum(PROJECT_STATUSES).optional(),
  startDate: dateOnlySchema.nullable().optional(),
  endDate: dateOnlySchema.nullable().optional(),
  description: descriptionSchema.nullable().optional(),
})
export type ProjectCreateInput = z.infer<typeof projectCreateSchema>

export const projectUpdateSchema = projectCreateSchema.omit({ id: true }).partial().extend({ id: z.string().uuid() })
export type ProjectUpdateInput = z.infer<typeof projectUpdateSchema>

export const memberCreateSchema = z.object({
  id: z.string().uuid().optional(),
  projectId: z.string().uuid(),
  userId: z.string().uuid(),
  role: z.enum(MEMBER_ROLES).optional(),
})
export type MemberCreateInput = z.infer<typeof memberCreateSchema>

export const memberUpdateSchema = z.object({
  id: z.string().uuid(),
  role: z.enum(MEMBER_ROLES),
})
export type MemberUpdateInput = z.infer<typeof memberUpdateSchema>

export const milestoneCreateSchema = z.object({
  id: z.string().uuid().optional(),
  projectId: z.string().uuid(),
  title: titleSchema,
  sequence: sequenceSchema.optional(),
  dueDate: dateOnlySchema.nullable().optional(),
  status: z.enum(MILESTONE_STATUSES).optional(),
})
export type MilestoneCreateInput = z.infer<typeof milestoneCreateSchema>

export const milestoneUpdateSchema = z.object({
  id: z.string().uuid(),
  title: titleSchema.optional(),
  sequence: sequenceSchema.optional(),
  dueDate: dateOnlySchema.nullable().optional(),
  status: z.enum(MILESTONE_STATUSES).optional(),
})
export type MilestoneUpdateInput = z.infer<typeof milestoneUpdateSchema>

export const templateItemSchema = z.object({
  title: titleSchema,
  offsetDays: z.coerce.number().int().min(0).max(OFFSET_DAYS_MAX),
  sequence: sequenceSchema,
})
export type TemplateItemInput = z.infer<typeof templateItemSchema>

const templateItemsSchema = z
  .array(templateItemSchema)
  .min(1, 'delivery_projects.errors.templateItemsRequired')
  .max(TEMPLATE_ITEMS_MAX, 'delivery_projects.errors.templateItemsTooMany')

export const templateCreateSchema = z.object({
  id: z.string().uuid().optional(),
  name: nameSchema,
  isDefault: z.boolean().optional(),
  items: templateItemsSchema,
})
export type TemplateCreateInput = z.infer<typeof templateCreateSchema>

export const templateUpdateSchema = z.object({
  id: z.string().uuid(),
  name: nameSchema.optional(),
  isDefault: z.boolean().optional(),
  items: templateItemsSchema.optional(),
})
export type TemplateUpdateInput = z.infer<typeof templateUpdateSchema>

export const callBookedPayloadSchema = z.object({
  prospectId: z.string().uuid(),
  personId: z.string().uuid(),
  companyId: z.string().uuid().nullable().optional(),
  ownerUserId: z.string().uuid().nullable().optional(),
  touchId: z.string().uuid().nullable().optional(),
  tenantId: z.string().uuid(),
  organizationId: z.string().uuid(),
})
export type CallBookedPayload = z.infer<typeof callBookedPayloadSchema>

export const leadFromCallSchema = z.object({
  prospectId: z.string().uuid().nullable().optional(),
  personId: z.string().uuid(),
  companyId: z.string().uuid().nullable().optional(),
  ownerUserId: z.string().uuid().nullable().optional(),
  touchId: z.string().uuid().nullable().optional(),
  tenantId: z.string().uuid().optional(),
  organizationId: z.string().uuid().optional(),
})
export type LeadFromCallInput = z.infer<typeof leadFromCallSchema>

export const projectFromDealSchema = z.object({
  dealId: z.string().uuid(),
  startDate: dateOnlySchema.nullable().optional(),
  tenantId: z.string().uuid().optional(),
  organizationId: z.string().uuid().optional(),
})
export type ProjectFromDealInput = z.infer<typeof projectFromDealSchema>

export const dealWonPayloadSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  organizationId: z.string().uuid(),
  ownerUserId: z.string().uuid().nullable().optional(),
  title: z.string().optional(),
})
export type DealWonPayload = z.infer<typeof dealWonPayloadSchema>

export const pipelineConfigSchema = z.object({
  pipelineId: z.string().uuid(),
  leadStageId: z.string().uuid(),
})
export type PipelineConfig = z.infer<typeof pipelineConfigSchema>
