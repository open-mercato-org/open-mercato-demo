import { z } from 'zod'
import { AGENT_BUDGETS, PROCESS_KEYS, TEXT_LIMITS } from './constants'

const nullableText = (max: number) => z.string().max(max).nullable()

export const scoutSourceSchema = z
  .object({
    url: z.string().min(1).max(TEXT_LIMITS.url),
    title: nullableText(TEXT_LIMITS.sourceTitle),
    publishedAt: nullableText(40),
  })
  .strict()

export const scoutCompanySchema = z
  .object({
    name: z.string().min(1).max(TEXT_LIMITS.companyName),
    domain: nullableText(TEXT_LIMITS.domain),
    websiteUrl: nullableText(TEXT_LIMITS.url),
    country: nullableText(2),
    industry: nullableText(TEXT_LIMITS.industry),
    headcountEstimate: z.number().int().min(0).max(10_000_000).nullable(),
    whyItFits: z.string().min(1).max(TEXT_LIMITS.whyItFits),
    sources: z.array(scoutSourceSchema).max(5),
  })
  .strict()

export const companyScoutResultSchema = z
  .object({
    companies: z.array(scoutCompanySchema).max(AGENT_BUDGETS.scout.maxCompanies),
  })
  .strict()

export type CompanyScoutResult = z.infer<typeof companyScoutResultSchema>
export type ScoutCompany = z.infer<typeof scoutCompanySchema>

export const researchFactSchema = z
  .object({
    key: z.string().min(1).max(TEXT_LIMITS.factKey),
    value: z.string().min(1).max(TEXT_LIMITS.factValue),
    sourceUrl: z.string().min(1).max(TEXT_LIMITS.url),
    observedAt: z.string().min(1).max(40),
    confidence: z.number().min(0).max(1),
    quote: z.string().min(1).max(TEXT_LIMITS.quote),
  })
  .strict()

export const researchSeatSchema = z
  .object({
    fullName: z.string().min(1).max(TEXT_LIMITS.personName),
    title: z.string().min(1).max(TEXT_LIMITS.seatTitle),
    publicProfileUrl: nullableText(TEXT_LIMITS.url),
    rank: z.number().int().min(1).max(AGENT_BUDGETS.researcher.maxSeats),
    rationale: z.string().min(1).max(TEXT_LIMITS.rationale),
    sourceUrl: z.string().min(1).max(TEXT_LIMITS.url),
  })
  .strict()

export const companyResearchResultSchema = z
  .object({
    facts: z.array(researchFactSchema).max(AGENT_BUDGETS.researcher.maxFacts),
    seats: z.array(researchSeatSchema).max(AGENT_BUDGETS.researcher.maxSeats),
  })
  .strict()

export type CompanyResearchResult = z.infer<typeof companyResearchResultSchema>
export type ResearchFact = z.infer<typeof researchFactSchema>
export type ResearchSeat = z.infer<typeof researchSeatSchema>

export const messageDraftResultSchema = z
  .object({
    subject: nullableText(TEXT_LIMITS.subject),
    body: z.string().min(1).max(TEXT_LIMITS.body),
    factsUsed: z.array(z.string().uuid()).max(50),
    figuresUsed: z.array(z.string().max(TEXT_LIMITS.figure)).max(20),
  })
  .strict()

export type MessageDraftResult = z.infer<typeof messageDraftResultSchema>

const uuid = () => z.string().uuid()

export const scoutStartSchema = z.object({ strategyId: uuid() }).strict()
export const researchStartSchema = z
  .object({
    companyId: uuid(),
    strategyId: uuid().optional(),
  })
  .strict()
export const draftStartSchema = z.object({ prospectId: uuid() }).strict()

export const pipelineStartCommandSchema = z
  .object({
    tenantId: uuid(),
    organizationId: uuid(),
    process: z.enum(PROCESS_KEYS),
    subjectId: uuid(),
    strategyId: uuid().nullable().optional(),
    companyId: uuid().nullable().optional(),
    prospectId: uuid().nullable().optional(),
    onBehalfOfUserId: uuid().nullable().optional(),
    reason: z.string().max(100).optional(),
  })
  .strict()

export type PipelineStartCommandInput = z.infer<typeof pipelineStartCommandSchema>

export const pipelineRunsQuerySchema = z
  .object({
    companyId: uuid().optional(),
    personId: uuid().optional(),
    strategyId: uuid().optional(),
    prospectIds: z.string().max(4000).optional(),
  })
  .strict()

export const pipelineHistoryQuerySchema = z
  .object({
    companyId: uuid().optional(),
    personId: uuid().optional(),
    limit: z.coerce.number().int().min(1).max(200).default(100),
  })
  .strict()
  .refine((value) => Boolean(value.companyId || value.personId), {
    message: 'bizdev_agents.errors.subjectRequired',
    path: ['companyId'],
  })

export const rollupQuerySchema = z
  .object({
    kind: z.enum(['owner', 'strategy', 'hook']),
  })
  .strict()

const looseRecord = z.record(z.string(), z.unknown())

export const scoutPrepareArgsSchema = z.object({ strategyId: uuid() })
export const scoutPersistArgsSchema = z.object({ strategyId: uuid(), result: looseRecord.nullable().optional() })
export const researchPrepareArgsSchema = z.object({ companyId: uuid(), strategyId: uuid() })
export const researchPersistArgsSchema = z.object({
  companyId: uuid(),
  strategyId: uuid(),
  result: looseRecord.nullable().optional(),
})
export const draftPrepareArgsSchema = z.object({ prospectId: uuid() })
export const draftFinalizeArgsSchema = z.object({
  prospectId: uuid(),
  attempt: z.coerce.number().int().min(1).max(2),
  prepared: looseRecord.nullable().optional(),
  result: looseRecord.nullable().optional(),
})
export const recordFailureArgsSchema = z.object({
  process: z.enum(PROCESS_KEYS),
  subjectId: uuid(),
  step: z.string().max(TEXT_LIMITS.stepLabel).optional(),
})

export const companyAddedPayloadSchema = z.object({
  tenantId: uuid(),
  organizationId: uuid(),
  profileId: uuid().optional(),
  companyId: uuid(),
  strategyId: uuid(),
  source: z.string().max(40).optional(),
  actorUserId: uuid().nullable().optional(),
})

export const prospectScoredPayloadSchema = z.object({
  tenantId: uuid(),
  organizationId: uuid(),
  prospectId: uuid(),
  personId: uuid().optional(),
  companyId: uuid().optional(),
  strategyId: uuid().optional(),
  band: z.string().max(40).nullable().optional(),
  nextAction: z.string().max(40).nullable().optional(),
  changed: z.boolean().optional(),
  ownerUserId: uuid().nullable().optional(),
  operatorUserId: uuid().nullable().optional(),
})

export const factConfirmedPayloadSchema = z.object({
  tenantId: uuid(),
  organizationId: uuid(),
  factId: uuid().optional(),
  companyId: uuid(),
  strategyId: uuid().nullable().optional(),
  actorUserId: uuid().nullable().optional(),
})

export const seedEvalsArgsSchema = z.object({
  tenantId: uuid(),
  organizationId: uuid(),
})

export const cockpitQuerySchema = z
  .object({
    strategyId: z.string().uuid().optional(),
  })
  .strict()
