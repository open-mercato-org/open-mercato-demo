import { z } from 'zod'
import {
  DRAFT_CHANNELS,
  DRAFT_ORIGINS,
  DRAFT_STATUSES,
  SUPERSEDED_REASONS,
  TEXT_LIMITS,
  TOUCH_ACTIONS,
  TOUCH_CHANNELS,
  TOUCH_OUTCOMES,
} from './constants'
import { BODY_HARD_MAX, SUBJECT_HARD_MAX } from '../lib/channels'

const uuid = () => z.string().uuid()

const scoped = {
  tenantId: uuid().optional(),
  organizationId: uuid().optional(),
}

const optionalText = (max: number, message: string) =>
  z.preprocess(
    (value) => (typeof value === 'string' && value.trim().length === 0 ? null : value),
    z.string().trim().max(max, message).nullable().optional(),
  )

export const draftChannelSchema = z.enum(DRAFT_CHANNELS)
export const draftStatusSchema = z.enum(DRAFT_STATUSES)
export const touchChannelSchema = z.enum(TOUCH_CHANNELS)
export const touchActionSchema = z.enum(TOUCH_ACTIONS)
export const touchOutcomeSchema = z.enum(TOUCH_OUTCOMES)

const draftBody = z.string().max(BODY_HARD_MAX, 'outreach.errors.bodyTooLong')
const draftSubject = optionalText(SUBJECT_HARD_MAX, 'outreach.errors.subjectTooLong')
const factIds = z.array(uuid()).max(TEXT_LIMITS.factsUsed, 'outreach.errors.tooManyFacts')

export const idSchema = z.object({ id: uuid() }).passthrough()
export type IdInput = z.infer<typeof idSchema>

export const draftCreateSchema = z
  .object({
    ...scoped,
    prospectId: uuid(),
    channel: draftChannelSchema,
    hookId: uuid().nullable().optional(),
    subject: draftSubject,
    body: draftBody,
    factsUsed: factIds,
    origin: z.enum(DRAFT_ORIGINS).optional(),
    agentRunId: optionalText(TEXT_LIMITS.agentRunId, 'outreach.errors.agentRunIdTooLong'),
  })
  .strict()
export type DraftCreateInput = z.infer<typeof draftCreateSchema>

export const draftUpdateSchema = z
  .object({
    ...scoped,
    id: uuid(),
    subject: draftSubject,
    body: draftBody.optional(),
    factsUsed: factIds.optional(),
  })
  .strict()
export type DraftUpdateInput = z.infer<typeof draftUpdateSchema>

export const draftApproveSchema = z.object({ ...scoped, id: uuid() }).strict()
export type DraftApproveInput = z.infer<typeof draftApproveSchema>

export const draftDiscardSchema = z
  .object({
    ...scoped,
    id: uuid(),
    reason: optionalText(TEXT_LIMITS.discardReason, 'outreach.errors.reasonTooLong'),
  })
  .strict()
export type DraftDiscardInput = z.infer<typeof draftDiscardSchema>

export const draftSupersedeSchema = z
  .object({
    ...scoped,
    id: uuid(),
    reason: z.enum(SUPERSEDED_REASONS),
  })
  .strict()
export type DraftSupersedeInput = z.infer<typeof draftSupersedeSchema>

const isoDateTime = z.coerce.date()

export const touchLogSchema = z
  .object({
    ...scoped,
    prospectId: uuid(),
    draftId: uuid().nullable().optional(),
    channel: touchChannelSchema,
    action: touchActionSchema,
    outcome: touchOutcomeSchema.optional(),
    occurredAt: isoDateTime.optional(),
    text: optionalText(TEXT_LIMITS.touchText, 'outreach.errors.touchTextTooLong'),
    note: optionalText(TEXT_LIMITS.touchNote, 'outreach.errors.touchNoteTooLong'),
  })
  .strict()
export type TouchLogInput = z.infer<typeof touchLogSchema>

export const touchOutcomeUpdateSchema = z
  .object({
    ...scoped,
    id: uuid(),
    outcome: touchOutcomeSchema,
    note: optionalText(TEXT_LIMITS.touchNote, 'outreach.errors.touchNoteTooLong'),
  })
  .strict()
export type TouchOutcomeUpdateInput = z.infer<typeof touchOutcomeUpdateSchema>

export const prospectResumeSchema = z
  .object({
    ...scoped,
    prospectId: uuid(),
    reason: optionalText(TEXT_LIMITS.resumeReason, 'outreach.errors.reasonTooLong'),
  })
  .strict()
export type ProspectResumeInput = z.infer<typeof prospectResumeSchema>

export const prospectHoldSchema = z
  .object({
    ...scoped,
    prospectId: uuid(),
    unansweredCount: z.number().int().min(0).max(1000),
  })
  .strict()
export type ProspectHoldInput = z.infer<typeof prospectHoldSchema>

export const draftListQuerySchema = z
  .object({
    id: uuid().optional(),
    ids: z.string().max(4000).optional(),
    page: z.coerce.number().min(1).default(1),
    pageSize: z.coerce.number().min(1).max(100).default(50),
    sortField: z.string().max(40).optional().default('updatedAt'),
    sortDir: z.enum(['asc', 'desc']).optional().default('desc'),
    prospectId: uuid().optional(),
    customerPersonId: uuid().optional(),
    hookId: uuid().optional(),
    channel: draftChannelSchema.optional(),
    status: z.string().max(200).optional(),
  })
  .passthrough()
export type DraftListQuery = z.infer<typeof draftListQuerySchema>

export const touchListQuerySchema = z
  .object({
    id: uuid().optional(),
    ids: z.string().max(4000).optional(),
    page: z.coerce.number().min(1).default(1),
    pageSize: z.coerce.number().min(1).max(100).default(50),
    sortField: z.string().max(40).optional().default('occurredAt'),
    sortDir: z.enum(['asc', 'desc']).optional().default('desc'),
    prospectId: uuid().optional(),
    customerPersonId: uuid().optional(),
    draftId: uuid().optional(),
    action: touchActionSchema.optional(),
    outcome: touchOutcomeSchema.optional(),
  })
  .passthrough()
export type TouchListQuery = z.infer<typeof touchListQuerySchema>

export const callBookedPayloadSchema = z.object({
  prospectId: uuid(),
  personId: uuid(),
  companyId: uuid().nullable(),
  ownerUserId: uuid().nullable(),
  touchId: uuid(),
  tenantId: uuid(),
  organizationId: uuid(),
})
export type CallBookedPayload = z.infer<typeof callBookedPayloadSchema>

export const hookUpdatedPayloadSchema = z.object({
  id: uuid(),
  tenantId: uuid(),
  organizationId: uuid(),
  status: z.string().max(40).nullable().optional(),
  channels: z.array(z.string().max(60)).max(20).optional(),
})
export type HookUpdatedPayload = z.infer<typeof hookUpdatedPayloadSchema>

export const ownerChangedPayloadSchema = z.object({
  prospectId: uuid(),
  previousOwnerUserId: uuid().nullable().optional(),
  ownerUserId: uuid().nullable().optional(),
  tenantId: uuid(),
  organizationId: uuid(),
})
export type OwnerChangedPayload = z.infer<typeof ownerChangedPayloadSchema>

export const sweepPayloadSchema = z.object({
  scope: z.object({ tenantId: uuid(), organizationId: uuid() }),
  now: z.string().datetime().optional(),
})
export type SweepPayload = z.infer<typeof sweepPayloadSchema>
