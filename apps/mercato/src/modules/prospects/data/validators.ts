import { z } from 'zod'
import {
  CONNECTION_STRENGTHS,
  COMPANY_IMPORT_MAX_BYTES,
  CONNECTIONS_IMPORT_MAX_BYTES,
  MAX_SEAT_RANK,
  OUTREACH_STATES,
  RECORD_ORIGINS,
  TEXT_LIMITS,
  WARMTH_LEVELS,
  WORK_LIST_TABS,
  BANDS,
} from './constants'

const uuid = () => z.string().uuid()

const optionalText = (max: number) =>
  z.preprocess(
    (value) => (typeof value === 'string' && value.trim().length === 0 ? null : value),
    z.string().trim().max(max).nullable().optional(),
  )

const httpUrl = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .url('prospects.errors.invalidUrl')
    .refine((value) => /^https?:\/\//i.test(value), { message: 'prospects.errors.invalidUrl' })

const optionalHttpUrl = (max: number) =>
  z.preprocess(
    (value) => (typeof value === 'string' && value.trim().length === 0 ? null : value),
    httpUrl(max).nullable().optional(),
  )

const isoDate = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'prospects.errors.invalidDate')
  .refine((value) => !Number.isNaN(new Date(`${value}T00:00:00Z`).getTime()), { message: 'prospects.errors.invalidDate' })

const scoped = {
  tenantId: uuid().optional(),
  organizationId: uuid().optional(),
}

export const companyDetailsSchema = z.object({
  name: z.string().trim().min(1).max(TEXT_LIMITS.companyName),
  domain: optionalText(TEXT_LIMITS.domain),
  websiteUrl: optionalHttpUrl(TEXT_LIMITS.websiteUrl),
  industry: optionalText(TEXT_LIMITS.industry),
  country: z.preprocess(
    (value) => (typeof value === 'string' && value.trim().length === 0 ? null : value),
    z.string().trim().regex(/^[A-Za-z]{2}$/, 'prospects.errors.invalidCountry').nullable().optional(),
  ),
  headcount: z.number().int().min(0).max(10_000_000).nullable().optional(),
})

export const companyAddSchema = z
  .object({
    ...scoped,
    strategyId: uuid(),
    company: z.union([z.object({ customerCompanyId: uuid() }), companyDetailsSchema]),
    source: z.enum(['manual', 'import', 'agent']).optional(),
    discoveryReason: optionalText(TEXT_LIMITS.discoveryReason),
    agentRunId: optionalText(TEXT_LIMITS.agentRunId),
    notes: optionalText(TEXT_LIMITS.notes),
    sourceUrl: optionalHttpUrl(TEXT_LIMITS.sourceUrl),
  })
  .strict()

export type CompanyAddInput = z.infer<typeof companyAddSchema>

export const companyRemoveSchema = z.object({ ...scoped, id: uuid() }).strict()
export type CompanyRemoveInput = z.infer<typeof companyRemoveSchema>
export type CompanyDetailsInput = z.infer<typeof companyDetailsSchema>

export const companyImportPreviewSchema = z
  .object({
    strategyId: uuid(),
    content: z.string().min(1).max(COMPANY_IMPORT_MAX_BYTES),
  })
  .strict()

export const companyImportCommitSchema = z.object({ previewId: uuid() }).strict()

export const factRecordSchema = z
  .object({
    ...scoped,
    customerCompanyId: uuid(),
    strategyId: uuid().nullable().optional(),
    key: z
      .string()
      .trim()
      .min(1)
      .max(TEXT_LIMITS.factKey)
      .regex(/^[a-z0-9_]+(?:[.:][a-z0-9_]+)*$/, 'prospects.errors.invalidFactKey'),
    value: z.string().trim().min(1).max(TEXT_LIMITS.factValue),
    sourceUrl: httpUrl(TEXT_LIMITS.sourceUrl),
    observedAt: isoDate,
    confidence: z.number().min(0).max(1).nullable().optional(),
    origin: z.enum(RECORD_ORIGINS).optional(),
    agentRunId: optionalText(TEXT_LIMITS.agentRunId),
    skipIfSameValue: z.boolean().optional(),
  })
  .strict()

export type FactRecordInput = z.infer<typeof factRecordSchema>

export const factConfirmSchema = z
  .object({
    id: uuid(),
    value: z.string().trim().min(1).max(TEXT_LIMITS.factValue).optional(),
    sourceUrl: httpUrl(TEXT_LIMITS.sourceUrl).optional(),
    observedAt: isoDate.optional(),
  })
  .strict()

export type FactConfirmInput = z.infer<typeof factConfirmSchema>

export const factRejectSchema = z
  .object({
    id: uuid(),
    reason: optionalText(TEXT_LIMITS.rejectedReason),
  })
  .strict()

export type FactRejectInput = z.infer<typeof factRejectSchema>

export const seatPersonSchema = z.object({
  firstName: z.string().trim().min(1).max(TEXT_LIMITS.personName),
  lastName: z.string().trim().min(1).max(TEXT_LIMITS.personName),
  jobTitle: optionalText(TEXT_LIMITS.seatTitle),
  profileUrl: optionalHttpUrl(TEXT_LIMITS.profileUrl),
})

export const seatSetSchema = z
  .object({
    ...scoped,
    customerCompanyId: uuid(),
    strategyId: uuid(),
    rank: z.number().int().min(1).max(MAX_SEAT_RANK),
    seatTitle: z.string().trim().min(1).max(TEXT_LIMITS.seatTitle),
    rationale: optionalText(TEXT_LIMITS.rationale),
    sourceUrl: optionalHttpUrl(TEXT_LIMITS.sourceUrl),
    person: z.union([z.object({ customerPersonId: uuid() }), seatPersonSchema]),
    origin: z.enum(RECORD_ORIGINS).optional(),
    agentRunId: optionalText(TEXT_LIMITS.agentRunId),
  })
  .strict()

export type SeatSetInput = z.infer<typeof seatSetSchema>
export type SeatPersonInput = z.infer<typeof seatPersonSchema>

export const seatPromoteSchema = z.object({ id: uuid() }).strict()
export type SeatPromoteInput = z.infer<typeof seatPromoteSchema>

export const seatRemoveSchema = z.object({ id: uuid() }).strict()
export type SeatRemoveInput = z.infer<typeof seatRemoveSchema>

export const connectionsImportSchema = z
  .object({
    content: z.string().min(1).max(CONNECTIONS_IMPORT_MAX_BYTES),
  })
  .strict()

export const connectionCreateSchema = z
  .object({
    fullName: z.string().trim().min(1).max(TEXT_LIMITS.connectionName),
    companyName: optionalText(TEXT_LIMITS.connectionCompany),
    position: optionalText(TEXT_LIMITS.connectionPosition),
    profileUrl: optionalHttpUrl(TEXT_LIMITS.profileUrl),
    strength: z.enum(CONNECTION_STRENGTHS).optional(),
    customerPersonId: uuid().nullable().optional(),
  })
  .strict()

export type ConnectionCreateInput = z.infer<typeof connectionCreateSchema>

export const connectionStrengthSchema = z
  .object({
    id: uuid(),
    strength: z.enum(CONNECTION_STRENGTHS),
  })
  .strict()

export type ConnectionStrengthInput = z.infer<typeof connectionStrengthSchema>

export const connectionDeleteSchema = z.object({ id: uuid() }).strict()
export type ConnectionDeleteInput = z.infer<typeof connectionDeleteSchema>

export const warmthSetSchema = z
  .object({
    id: uuid(),
    warmthLevel: z.enum(WARMTH_LEVELS).nullable(),
  })
  .strict()

export type WarmthSetInput = z.infer<typeof warmthSetSchema>

export const takeOverSchema = z
  .object({
    id: uuid(),
    reason: z.string().trim().min(1).max(TEXT_LIMITS.takeOverReason),
    ownerUserId: uuid().optional(),
  })
  .strict()

export type TakeOverInput = z.infer<typeof takeOverSchema>

export const delegateSchema = z
  .object({
    id: uuid(),
    operatorUserId: uuid().nullable(),
  })
  .strict()

export type DelegateInput = z.infer<typeof delegateSchema>

export const outreachStateSchema = z
  .object({
    ...scoped,
    id: uuid(),
    outreachState: z.enum(OUTREACH_STATES),
    reason: optionalText(TEXT_LIMITS.takeOverReason),
  })
  .strict()

export type OutreachStateInput = z.infer<typeof outreachStateSchema>

export const rescoreSchema = z
  .object({
    ...scoped,
    prospectIds: z.array(uuid()).min(1).max(100).optional(),
    customerCompanyId: uuid().optional(),
    customerPersonId: uuid().optional(),
    strategyId: uuid().optional(),
    strategyVersionId: uuid().optional(),
  })
  .strict()
  .refine(
    (value) => Boolean(value.prospectIds?.length || value.customerCompanyId || value.customerPersonId),
    { message: 'prospects.errors.rescoreTargetRequired', path: ['prospectIds'] },
  )

export type RescoreInput = z.infer<typeof rescoreSchema>

export const workListQuerySchema = z.object({
  tab: z.enum(WORK_LIST_TABS).default('next'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  band: z.enum(BANDS).optional(),
  strategyId: uuid().optional(),
  state: z.enum(OUTREACH_STATES).optional(),
  scope: z.enum(['mine', 'all']).default('mine'),
})

export type WorkListQuery = z.infer<typeof workListQuerySchema>
