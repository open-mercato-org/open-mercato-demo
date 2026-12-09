import { z } from 'zod'

export const SELENA_FIXTURE_IDS = ['PT-1', 'PL-1', 'RO-1', 'PL-2', 'PT-2'] as const

export const selenaFixtureIdSchema = z.enum(SELENA_FIXTURE_IDS)

export type SelenaFixtureId = z.infer<typeof selenaFixtureIdSchema>

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

export const selenaClaimFixtureSchema = z.object({
  id: selenaFixtureIdSchema,
  act: z.number().int().min(1).max(3),
  country: z.string().regex(/^[A-Z]{2}$/),
  language: z.string().min(2).max(8),
  customerKey: z.string().min(1),
  from: z.object({ name: z.string().min(1), email: z.string().email() }),
  receivedAt: z.string().datetime(),
  subject: z.string().min(1).max(300),
  body: z.string().min(1).max(7000),
  attachments: z.array(z.object({
    fileName: z.string().min(1),
    mimeType: z.string().min(1),
    description: z.string().min(1),
  })),
  product: z.object({
    sku: z.string().min(1),
    lotNumber: z.string().min(1).nullable(),
    invoiceNumber: z.string().min(1).nullable(),
    quantity: z.number().int().positive(),
  }),
  translationPl: z.object({ subject: z.string().min(1).max(300), body: z.string().min(1).max(7000) }).optional(),
  expected: z.object({
    installationCity: z.string().min(1),
    installationDate: isoDate,
    ambientTempC: z.number(),
    outcome: z.string().min(1),
  }),
})

export type SelenaClaimFixture = z.infer<typeof selenaClaimFixtureSchema>

export const selenaWeatherEntrySchema = z.object({
  city: z.string().min(1),
  country: z.string().regex(/^[A-Z]{2}$/),
  date: isoDate,
  tempC: z.number(),
  minC: z.number(),
  maxC: z.number(),
  conditions: z.string().min(1),
})

export const selenaWeatherFixtureSchema = z.object({
  source: z.string().min(1),
  entries: z.array(selenaWeatherEntrySchema),
})

export type SelenaWeatherEntry = z.infer<typeof selenaWeatherEntrySchema>

export const selenaInboundFreeFormSchema = z.object({
  from: z.string().trim().email(),
  fromName: z.string().trim().min(1).max(200).optional(),
  subject: z.string().trim().min(1).max(300),
  body: z.string().trim().min(1).max(7000),
  language: z.string().trim().min(2).max(8).optional(),
  attachments: z.array(z.object({
    fileName: z.string().trim().min(1).max(255),
    mimeType: z.string().trim().min(1).max(120),
  })).max(10).optional(),
})

export const selenaInboundEmailSchema = z.union([
  z.object({ fixtureId: selenaFixtureIdSchema }).strict(),
  selenaInboundFreeFormSchema.strict(),
])

export type SelenaInboundEmailInput = z.infer<typeof selenaInboundEmailSchema>

export const selenaInboundEmailResponseSchema = z.object({
  claimId: z.string().uuid(),
  claimNumber: z.string().nullable(),
  created: z.boolean(),
  processInstanceId: z.string().uuid().nullable(),
})

export type SelenaInboundEmailResponse = z.infer<typeof selenaInboundEmailResponseSchema>

export const SELENA_INBOX_STATUSES = ['not_sent', 'in_progress', 'waiting_for_me', 'closed'] as const

export const selenaInboxStatusSchema = z.enum(SELENA_INBOX_STATUSES)

export type SelenaInboxStatus = z.infer<typeof selenaInboxStatusSchema>

export const selenaInboxItemSchema = z.object({
  fixtureId: selenaFixtureIdSchema,
  act: z.number().int(),
  country: z.string(),
  language: z.string(),
  customerName: z.string(),
  fromName: z.string(),
  fromEmail: z.string(),
  subject: z.string(),
  preview: z.string(),
  receivedAt: z.string(),
  status: selenaInboxStatusSchema,
  claimId: z.string().uuid().nullable(),
  claimNumber: z.string().nullable(),
  claimStatus: z.string().nullable(),
})

export type SelenaInboxItem = z.infer<typeof selenaInboxItemSchema>

export const selenaInboxResponseSchema = z.object({
  items: z.array(selenaInboxItemSchema),
})

export const claimEvidenceSourceSchema = z.object({
  type: z.string().min(1).max(60),
  ref: z.string().min(1).max(300),
})

export type ClaimEvidenceSource = z.infer<typeof claimEvidenceSourceSchema>

export const moneySchema = z.object({
  amount: z.number(),
  currency: z.string().min(3).max(3),
})

export const claimEvidenceSchema = z.object({
  language: z.string().min(2).max(8),
  customerId: z.string().min(1),
  invoiceId: z.string().nullable(),
  sku: z.string().min(1),
  lotNumber: z.string().nullable(),
  installationDate: z.string().nullable(),
  installationCity: z.string().nullable(),
  ambientTempC: z.number().nullable(),
  productTempRange: z.object({ minC: z.number(), maxC: z.number() }),
  symptoms: z.array(z.string().min(1).max(80)).max(12),
  otherClaimsSameLot: z.number().int().min(0),
  claimValue: moneySchema,
  missingData: z.array(z.string().min(1).max(120)).max(20),
  sources: z.array(claimEvidenceSourceSchema).max(40),
})

export type ClaimEvidence = z.infer<typeof claimEvidenceSchema>

export const SELENA_PROPOSED_STATUSES = ['rejected_application_error', 'accepted', 'lab_test_required', 'need_more_info'] as const

export const selenaProposedStatusSchema = z.enum(SELENA_PROPOSED_STATUSES)

export type SelenaProposedStatus = z.infer<typeof selenaProposedStatusSchema>

export const SELENA_REMEDIES = ['none', 'goodwill_discount', 'replacement', 'credit_note'] as const

export const claimDispositionProposalSchema = z.object({
  proposedStatus: selenaProposedStatusSchema,
  confidence: z.number().min(0).max(1),
  rationale: z.string().min(1).max(2000),
  evidenceRefs: z.array(z.string().min(1).max(300)).max(40),
  suggestedRemedy: z.enum(SELENA_REMEDIES),
  remedyValue: moneySchema.nullable(),
})

export type ClaimDispositionProposal = z.infer<typeof claimDispositionProposalSchema>

export const customerReplyProposalSchema = z.object({
  language: z.string().min(2).max(8),
  subject: z.string().min(1).max(300),
  body: z.string().min(1).max(6000),
  attachments: z.array(z.string().min(1).max(200)).max(10),
  translationPl: z.object({
    subject: z.string().min(1).max(300),
    body: z.string().min(1).max(6000),
  }),
})

export type CustomerReplyProposal = z.infer<typeof customerReplyProposalSchema>

export const goodwillDiscountProposalSchema = z.object({
  customerId: z.string().min(1),
  sku: z.literal('FOAM-PRO65-W'),
  discountPct: z.number().min(0).max(100),
  validUntil: z.string().min(1),
})

export type GoodwillDiscountProposal = z.infer<typeof goodwillDiscountProposalSchema>

export const replacementOrderProposalSchema = z.object({
  customerId: z.string().min(1),
  lines: z.array(z.object({ sku: z.string().min(1), quantity: z.number().positive() })).min(1).max(20),
  note: z.string().max(2000),
})

export const creditNoteProposalSchema = z.object({
  customerId: z.string().min(1),
  invoiceId: z.string().nullable(),
  amount: moneySchema,
  reason: z.string().min(1).max(2000),
})

export const taskProposalSchema = z.object({
  assigneeRole: z.string().min(1).max(60),
  title: z.string().min(1).max(200),
  description: z.string().max(4000),
  dueDate: z.string().min(1),
})

export const claimResearcherInputSchema = z.object({
  claimId: z.string().uuid(),
})

export const claimResearcherResultSchema = z.object({
  kind: z.literal('research'),
  data: claimEvidenceSchema,
})

export const gateFeedbackSchema = z.object({
  ruleIds: z.array(z.string()).max(20),
  attempt: z.number().int().min(0),
})

export const claimDeciderInputSchema = z.object({
  claimId: z.string().uuid(),
  evidence: claimEvidenceSchema,
  customerSegment: z.enum(['standard', 'strategic']).nullable(),
  lotAlertActive: z.boolean(),
  forceWrongProposal: z.boolean(),
  gateFeedback: gateFeedbackSchema.nullable(),
})

export type ClaimDeciderInput = z.infer<typeof claimDeciderInputSchema>

export const claimDeciderResultSchema = z.object({
  kind: z.literal('research'),
  data: claimDispositionProposalSchema,
})

export const SELENA_CUSTOMER_REPLY_ACTION = 'selena_demo.customer_reply.record'

export const customerReplyRecordInputSchema = z.object({
  claimId: z.string().uuid(),
  reply: customerReplyProposalSchema,
})

export type CustomerReplyRecordInput = z.infer<typeof customerReplyRecordInputSchema>

export const claimCommunicatorResultSchema = z.object({
  kind: z.literal('proposal'),
  proposal: z.object({
    actions: z
      .array(
        z.object({
          type: z.literal(SELENA_CUSTOMER_REPLY_ACTION),
          payload: customerReplyRecordInputSchema,
        }),
      )
      .min(1)
      .max(1),
    confidence: z.number().min(0).max(1),
    rationale: z.string().min(1).max(2000),
  }),
})

export const SELENA_GATE_RULE_IDS = ['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8', 'R9'] as const

export const selenaGateRuleIdSchema = z.enum(SELENA_GATE_RULE_IDS)

export type SelenaGateRuleId = z.infer<typeof selenaGateRuleIdSchema>

export const SELENA_GATE_EFFECTS = ['reject', 'quality_manager', 'technical_advisor', 'human', 'hold_close', 'auto_allowed'] as const

export const SELENA_GATE_ROUTES = ['blocked', 'advisor', 'quality_manager', 'auto'] as const

export const selenaGateRouteSchema = z.enum(SELENA_GATE_ROUTES)

export type SelenaGateRoute = z.infer<typeof selenaGateRouteSchema>

export const gateRuleResultSchema = z.object({
  ruleId: selenaGateRuleIdSchema,
  fired: z.boolean(),
  effect: z.enum(SELENA_GATE_EFFECTS),
  reasonCode: z.string().regex(/^[a-z0-9_.:-]{1,64}$/),
  facts: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
})

export type GateRuleResult = z.infer<typeof gateRuleResultSchema>

export const gateSummarySchema = z.object({
  route: selenaGateRouteSchema,
  fired: z.array(gateRuleResultSchema),
  autoExecute: z.boolean(),
})

export type GateSummary = z.infer<typeof gateSummarySchema>

export const selenaDemoSettingsSchema = z.object({
  clusterMinClaims: z.number().int().min(2).max(20).default(3),
  clusterWindowDays: z.number().int().min(1).max(365).default(30),
  clusterMinCountries: z.number().int().min(1).max(10).default(2),
  autoExecute: z.boolean().default(false),
  forceWrongProposal: z.boolean().default(false),
})

export type SelenaDemoSettings = z.infer<typeof selenaDemoSettingsSchema>

export const gatePrepareInputSchema = z.object({
  claimId: z.string().uuid(),
})

export const gatePrepareResultSchema = z.object({
  customerSegment: z.enum(['standard', 'strategic']).nullable(),
  lotAlertActive: z.boolean(),
  forceWrongProposal: z.boolean(),
  gateFeedback: gateFeedbackSchema.nullable(),
  attempt: z.number().int().min(0),
  blockRoute: z.enum(['retry', 'manual']).nullable(),
})

export type GatePrepareResult = z.infer<typeof gatePrepareResultSchema>

export const gateEvaluateInputSchema = z.object({
  claimId: z.string().uuid(),
  evidence: claimEvidenceSchema,
  decision: claimDispositionProposalSchema,
  customerSegment: z.enum(['standard', 'strategic']).nullable().optional(),
  lotAlertActive: z.boolean().optional(),
})

export const gateBlockInputSchema = z.object({
  claimId: z.string().uuid(),
  workflowInstanceId: z.string().uuid(),
  attempt: z.coerce.number().int().min(0).default(0),
  customerSegment: z.enum(['standard', 'strategic']).nullable().optional(),
  lotAlertActive: z.boolean().optional(),
})

export const customerReplyRecordCommandInputSchema = z.object({
  claimId: z.string().uuid(),
  reply: customerReplyProposalSchema.optional(),
  proposalPayload: z.unknown().optional(),
})

export const claimStartReviewInputSchema = z.object({
  claimId: z.string().uuid(),
})

export const claimApplyDispositionInputSchema = z.object({
  claimId: z.string().uuid(),
  proposedStatus: selenaProposedStatusSchema,
  note: z.string().max(2000).nullable().optional(),
})

export type ClaimApplyDispositionInput = z.infer<typeof claimApplyDispositionInputSchema>

const claimInsightMilestoneSchema = z.object({
  key: z.string(),
  label: z.string(),
  order: z.number(),
  reached: z.boolean(),
  reachedAt: z.string().nullable(),
})

export const claimInsightResponseSchema = z.object({
  claimId: z.string().uuid(),
  claimNumber: z.string().nullable(),
  claimStatus: z.string(),
  email: z.object({ subject: z.string().nullable(), body: z.string(), language: z.string().nullable() }).nullable(),
  translationPl: z.object({ subject: z.string(), body: z.string() }).nullable(),
  workflow: z.object({ instanceId: z.string(), status: z.string(), currentStepId: z.string().nullable() }).nullable(),
  processInstanceId: z.string().nullable(),
  milestones: z.array(claimInsightMilestoneSchema),
  evidence: claimEvidenceSchema.nullable(),
  decision: claimDispositionProposalSchema.nullable(),
  gate: gateSummarySchema.nullable(),
  gateFeedback: gateFeedbackSchema.nullable(),
  reply: customerReplyProposalSchema.nullable(),
  replyStatus: z.enum(['pending', 'approved', 'rejected']).nullable(),
})


export type ClaimInsightResponse = z.infer<typeof claimInsightResponseSchema>
