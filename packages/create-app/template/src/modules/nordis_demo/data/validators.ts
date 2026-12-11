import { z } from 'zod'

export const NORDIS_FIXTURE_IDS = ['PT-1', 'PL-1', 'RO-1', 'PL-2', 'PT-2'] as const

export const nordisFixtureIdSchema = z.enum(NORDIS_FIXTURE_IDS)

export type NordisFixtureId = z.infer<typeof nordisFixtureIdSchema>

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

export const nordisClaimFixtureSchema = z.object({
  id: nordisFixtureIdSchema,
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

export type NordisClaimFixture = z.infer<typeof nordisClaimFixtureSchema>

export const nordisWeatherEntrySchema = z.object({
  city: z.string().min(1),
  country: z.string().regex(/^[A-Z]{2}$/),
  date: isoDate,
  tempC: z.number(),
  minC: z.number(),
  maxC: z.number(),
  conditions: z.string().min(1),
})

export const nordisWeatherFixtureSchema = z.object({
  source: z.string().min(1),
  entries: z.array(nordisWeatherEntrySchema),
})

export type NordisWeatherEntry = z.infer<typeof nordisWeatherEntrySchema>

export const nordisInboundFreeFormSchema = z.object({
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

export const nordisInboundEmailSchema = z.union([
  z.object({ fixtureId: nordisFixtureIdSchema }).strict(),
  nordisInboundFreeFormSchema.strict(),
])

export type NordisInboundEmailInput = z.infer<typeof nordisInboundEmailSchema>

export const nordisInboundEmailResponseSchema = z.object({
  claimId: z.string().uuid(),
  claimNumber: z.string().nullable(),
  created: z.boolean(),
  processInstanceId: z.string().uuid().nullable(),
})

export type NordisInboundEmailResponse = z.infer<typeof nordisInboundEmailResponseSchema>

export const NORDIS_INBOX_STATUSES = ['not_sent', 'in_progress', 'waiting_for_me', 'waiting_for_person', 'closed'] as const

export const nordisInboxStatusSchema = z.enum(NORDIS_INBOX_STATUSES)

export type NordisInboxStatus = z.infer<typeof nordisInboxStatusSchema>

export const nordisInboxItemSchema = z.object({
  fixtureId: nordisFixtureIdSchema,
  act: z.number().int(),
  country: z.string(),
  language: z.string(),
  customerName: z.string(),
  fromName: z.string(),
  fromEmail: z.string(),
  subject: z.string(),
  preview: z.string(),
  receivedAt: z.string(),
  status: nordisInboxStatusSchema,
  claimId: z.string().uuid().nullable(),
  claimNumber: z.string().nullable(),
  claimStatus: z.string().nullable(),
})

export type NordisInboxItem = z.infer<typeof nordisInboxItemSchema>

export const nordisInboxResponseSchema = z.object({
  items: z.array(nordisInboxItemSchema),
  demoTenant: z.boolean(),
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

export const NORDIS_PROPOSED_STATUSES = ['rejected_application_error', 'accepted', 'lab_test_required', 'need_more_info'] as const

export const nordisProposedStatusSchema = z.enum(NORDIS_PROPOSED_STATUSES)

export type NordisProposedStatus = z.infer<typeof nordisProposedStatusSchema>

export const NORDIS_REMEDIES = ['none', 'goodwill_discount', 'replacement', 'credit_note'] as const

export const claimDispositionProposalSchema = z.object({
  proposedStatus: nordisProposedStatusSchema,
  confidence: z.number().min(0).max(1),
  rationale: z.string().min(1).max(2000),
  evidenceRefs: z.array(z.string().min(1).max(300)).max(40),
  suggestedRemedy: z.enum(NORDIS_REMEDIES),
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

export type ReplacementOrderProposal = z.infer<typeof replacementOrderProposalSchema>

export type TaskProposal = z.infer<typeof taskProposalSchema>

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

export const NORDIS_CUSTOMER_REPLY_ACTION = 'nordis_demo.customer_reply.record'
export const NORDIS_GOODWILL_ACTION = 'nordis_demo.goodwill.grant'
export const NORDIS_CREDIT_NOTE_ACTION = 'nordis_demo.credit_note.create'
export const NORDIS_REPLACEMENT_ORDER_ACTION = 'nordis_demo.replacement_order.create'
export const NORDIS_TASK_ACTION = 'nordis_demo.task.create'

export const NORDIS_REMEDY_ACTIONS = [
  NORDIS_GOODWILL_ACTION,
  NORDIS_CREDIT_NOTE_ACTION,
  NORDIS_REPLACEMENT_ORDER_ACTION,
  NORDIS_TASK_ACTION,
] as const

export type NordisRemedyAction = typeof NORDIS_REMEDY_ACTIONS[number]

export const customerReplyRecordInputSchema = z.object({
  claimId: z.string().uuid(),
  reply: customerReplyProposalSchema,
})

export type CustomerReplyRecordInput = z.infer<typeof customerReplyRecordInputSchema>

export const goodwillActionPayloadSchema = z.object({
  claimId: z.string().uuid(),
  goodwill: goodwillDiscountProposalSchema,
})

export const creditNoteActionPayloadSchema = z.object({
  claimId: z.string().uuid(),
  creditNote: creditNoteProposalSchema,
})

export const replacementOrderActionPayloadSchema = z.object({
  claimId: z.string().uuid(),
  replacement: replacementOrderProposalSchema,
})

export const taskActionPayloadSchema = z.object({
  claimId: z.string().uuid(),
  task: taskProposalSchema,
})

export const communicatorActionSchema = z.union([
  z.object({ type: z.literal(NORDIS_CUSTOMER_REPLY_ACTION), payload: customerReplyRecordInputSchema }),
  z.object({ type: z.literal(NORDIS_GOODWILL_ACTION), payload: goodwillActionPayloadSchema }),
  z.object({ type: z.literal(NORDIS_CREDIT_NOTE_ACTION), payload: creditNoteActionPayloadSchema }),
  z.object({ type: z.literal(NORDIS_REPLACEMENT_ORDER_ACTION), payload: replacementOrderActionPayloadSchema }),
  z.object({ type: z.literal(NORDIS_TASK_ACTION), payload: taskActionPayloadSchema }),
])

export type CommunicatorAction = z.infer<typeof communicatorActionSchema>

export const claimCommunicatorResultSchema = z.object({
  kind: z.literal('proposal'),
  proposal: z.object({
    actions: z.array(communicatorActionSchema).min(1).max(4),
    confidence: z.number().min(0).max(1),
    rationale: z.string().min(1).max(2000),
  }),
})

export const nordisRemedyPlanSchema = z.object({
  reply: customerReplyProposalSchema.nullable(),
  goodwill: goodwillDiscountProposalSchema.nullable(),
  creditNote: creditNoteProposalSchema.nullable(),
  replacement: replacementOrderProposalSchema.nullable(),
  tasks: z.array(taskProposalSchema),
})

export type NordisRemedyPlan = z.infer<typeof nordisRemedyPlanSchema>

export const NORDIS_GATE_RULE_IDS = ['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8', 'R9'] as const

export const nordisGateRuleIdSchema = z.enum(NORDIS_GATE_RULE_IDS)

export type NordisGateRuleId = z.infer<typeof nordisGateRuleIdSchema>

export const NORDIS_GATE_EFFECTS = ['reject', 'quality_manager', 'technical_advisor', 'human', 'hold_close', 'auto_allowed'] as const

export const NORDIS_GATE_ROUTES = ['blocked', 'advisor', 'quality_manager', 'auto'] as const

export const nordisGateRouteSchema = z.enum(NORDIS_GATE_ROUTES)

export type NordisGateRoute = z.infer<typeof nordisGateRouteSchema>

export const gateRuleResultSchema = z.object({
  ruleId: nordisGateRuleIdSchema,
  fired: z.boolean(),
  effect: z.enum(NORDIS_GATE_EFFECTS),
  reasonCode: z.string().regex(/^[a-z0-9_.:-]{1,64}$/),
  facts: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
})

export type GateRuleResult = z.infer<typeof gateRuleResultSchema>

export const gateSummarySchema = z.object({
  route: nordisGateRouteSchema,
  fired: z.array(gateRuleResultSchema),
  autoExecute: z.boolean(),
})

export type GateSummary = z.infer<typeof gateSummarySchema>

export const nordisDemoSettingsSchema = z.object({
  clusterMinClaims: z.number().int().min(2).max(20).default(3),
  clusterWindowDays: z.number().int().min(1).max(365).default(30),
  clusterMinCountries: z.number().int().min(1).max(10).default(2),
  autoExecute: z.boolean().default(false),
  forceWrongProposal: z.boolean().default(false),
})

export type NordisDemoSettings = z.infer<typeof nordisDemoSettingsSchema>

export const NORDIS_TEMPERATURE_ASSESSMENTS = ['below_range', 'within_range', 'above_range', 'unknown'] as const

export const temperatureAssessmentSchema = z.enum(NORDIS_TEMPERATURE_ASSESSMENTS)

export const gatePrepareInputSchema = z.object({
  claimId: z.string().uuid(),
  evidence: z.unknown().optional(),
})

export const gatePrepareResultSchema = z.object({
  customerSegment: z.enum(['standard', 'strategic']).nullable(),
  lotAlertActive: z.boolean(),
  forceWrongProposal: z.boolean(),
  gateFeedback: gateFeedbackSchema.nullable(),
  attempt: z.number().int().min(0),
  blockRoute: z.enum(['retry', 'manual']).nullable(),
  temperatureAssessment: temperatureAssessmentSchema,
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
  temperatureAssessment: temperatureAssessmentSchema.catch('unknown').optional(),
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
  proposedStatus: nordisProposedStatusSchema,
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
  replyProposalId: z.string().uuid().nullable().optional(),
  openTask: z.object({ id: z.string().uuid(), stepId: z.string().nullable(), taskName: z.string(), status: z.string() }).nullable().optional(),
  viewerUserId: z.string().optional(),
})

export const claimReplyTextSchema = z.object({
  subject: z.string().trim().min(1).max(300),
  body: z.string().trim().min(1).max(6000),
})

export type ClaimReplyText = z.infer<typeof claimReplyTextSchema>

export const claimReplyEditSchema = claimReplyTextSchema.extend({
  translationPl: claimReplyTextSchema,
})

export type ClaimReplyEdit = z.infer<typeof claimReplyEditSchema>

export const claimReplyDecisionSchema = z.object({
  verdict: z.enum(['approve', 'reject']),
  reason: z.string().trim().max(2000).optional(),
  reply: claimReplyEditSchema.optional(),
})

export const CLAIM_REPLY_TRANSLATE_DIRECTIONS = ['to_customer', 'to_pl'] as const

export const claimReplyTranslateSchema = claimReplyTextSchema.extend({
  direction: z.enum(CLAIM_REPLY_TRANSLATE_DIRECTIONS),
})

export type ClaimReplyTranslateRequest = z.infer<typeof claimReplyTranslateSchema>

export const claimReplyTranslationOutputSchema = z.object({
  subject: z.string().min(1).max(300),
  body: z.string().min(1).max(6000),
})

export type ClaimReplyDecision = z.infer<typeof claimReplyDecisionSchema>

export type ClaimInsightResponse = z.infer<typeof claimInsightResponseSchema>

export const remedyGateInputSchema = z.object({
  claimId: z.string().uuid(),
  proposalPayload: z.unknown().optional(),
  decisionRoute: z.string().nullable().optional(),
})

export const remedyGateResultSchema = z.object({
  route: z.enum(['execute', 'quality_manager']),
  fired: z.array(gateRuleResultSchema),
  plan: nordisRemedyPlanSchema,
})

export type RemedyGateResult = z.infer<typeof remedyGateResultSchema>

export const remedyExecuteInputSchema = z.object({
  claimId: z.string().uuid(),
  proposalPayload: z.unknown().optional(),
  remedyApproval: z.string().nullable().optional(),
  workflowInstanceId: z.string().uuid().optional(),
})

export const remedyOutcomeSchema = z.object({
  kind: z.enum(['reply', 'goodwill', 'credit_note', 'replacement', 'task']),
  status: z.enum(['executed', 'skipped', 'failed']),
  reason: z.string().nullable(),
  reference: z.string().nullable(),
})

export type RemedyOutcome = z.infer<typeof remedyOutcomeSchema>

export const claimClosureCheckInputSchema = z.object({
  claimId: z.string().uuid(),
})

export const claimClosureCheckResultSchema = z.object({
  hold: z.boolean(),
  lotNumber: z.string().nullable(),
  alertId: z.string().nullable(),
})

export type ClaimClosureCheckResult = z.infer<typeof claimClosureCheckResultSchema>

export const claimCloseInputSchema = z.object({
  claimId: z.string().uuid(),
})

export const claimCloseResultSchema = z.object({
  claimId: z.string().uuid(),
  closed: z.boolean(),
  status: z.string().nullable(),
  reason: z.string().nullable(),
})

export type ClaimCloseResult = z.infer<typeof claimCloseResultSchema>

export const NORDIS_LOT_ALERT_STATUSES = ['active', 'decided'] as const

export const nordisLotAlertRecordSchema = z.object({
  alertId: z.string().uuid(),
  lotNumber: z.string().min(1),
  status: z.enum(NORDIS_LOT_ALERT_STATUSES),
  claimIds: z.array(z.string().uuid()),
  countries: z.array(z.string()),
  detectedAt: z.string(),
  decidedAt: z.string().nullable().default(null),
  workflowInstanceId: z.string().nullable().default(null),
  decisions: z.record(z.string(), z.enum(['approve', 'reject'])).nullable().default(null),
  decidedBy: z.string().nullable().default(null),
})

export type NordisLotAlertRecord = z.infer<typeof nordisLotAlertRecordSchema>

export const lotClusterDetectedPayloadSchema = z.object({
  alertId: z.string().uuid(),
  lotNumber: z.string().min(1),
  claimIds: z.array(z.string().uuid()),
  countries: z.array(z.string()),
  tenantId: z.string().uuid(),
  organizationId: z.string().uuid(),
})

export type LotClusterDetectedPayload = z.infer<typeof lotClusterDetectedPayloadSchema>

export const lotQualityEvidenceSchema = z.object({
  lotNumber: z.string().min(1),
  sku: z.string().nullable(),
  productionDate: z.string().nullable(),
  lotAgeDays: z.number().int().nullable(),
  claimCount: z.number().int().min(0),
  countries: z.array(z.object({ country: z.string(), claims: z.number().int().min(0) })).max(20),
  symptoms: z.array(z.string().min(1).max(80)).max(20),
  temperatures: z.array(z.object({
    claimId: z.string(),
    city: z.string().nullable(),
    ambientTempC: z.number().nullable(),
  })).max(30),
  allWithinProductRange: z.boolean(),
  productTempRange: z.object({ minC: z.number(), maxC: z.number() }).nullable(),
  summaryPl: z.string().min(1).max(3000),
  sources: z.array(claimEvidenceSourceSchema).max(60),
})

export type LotQualityEvidence = z.infer<typeof lotQualityEvidenceSchema>

export const lotQualityResearcherResultSchema = z.object({
  kind: z.literal('research'),
  data: lotQualityEvidenceSchema,
})

export const lotBlockProposalSchema = z.object({
  lotNumber: z.string().min(1),
  locations: z.array(z.object({
    warehouseCode: z.string(),
    city: z.string().nullable(),
    country: z.string().nullable(),
    quantity: z.number().nullable(),
  })).max(20),
  reason: z.string().min(1).max(1000),
})

export type LotBlockProposal = z.infer<typeof lotBlockProposalSchema>

export const qualitySummaryProposalSchema = z.object({
  titlePl: z.string().min(1).max(200),
  summaryPl: z.string().min(1).max(4000),
  titleEn: z.string().min(1).max(200),
  summaryEn: z.string().min(1).max(4000),
})

export type QualitySummaryProposal = z.infer<typeof qualitySummaryProposalSchema>

export const lotQualityActionsSchema = z.object({
  lotBlock: lotBlockProposalSchema,
  qualitySummary: qualitySummaryProposalSchema,
  labTask: taskProposalSchema,
  rationale: z.string().min(1).max(2000),
})

export type LotQualityActions = z.infer<typeof lotQualityActionsSchema>

export const lotQualityActionsResultSchema = z.object({
  kind: z.literal('research'),
  data: lotQualityActionsSchema,
})

export const LOT_ALERT_DECISION_KEYS = ['lotBlock', 'qualitySummary', 'labTask'] as const

export type LotAlertDecisionKey = typeof LOT_ALERT_DECISION_KEYS[number]

export const lotAlertStartInputSchema = z.object({
  alertId: z.string().uuid(),
  lotNumber: z.string().min(1),
  workflowInstanceId: z.string().uuid(),
})

export const lotAlertBlockNowInputSchema = z.object({
  alertId: z.string().uuid(),
  reason: z.string().trim().max(500).optional(),
})

export const lotAlertBlockNowResultSchema = z.object({
  alertId: z.string(),
  lotNumber: z.string(),
  lotsBlocked: z.number().int(),
})

export const lotAlertExecuteInputSchema = z.object({
  alertId: z.string().uuid(),
  lotNumber: z.string().min(1),
  actions: lotQualityActionsSchema,
  lotBlock: z.enum(['approve', 'reject']),
  qualitySummary: z.enum(['approve', 'reject']),
  labTask: z.enum(['approve', 'reject']),
})

export const nordisLotAlertViewSchema = z.object({
  alertId: z.string(),
  lotNumber: z.string(),
  status: z.enum(NORDIS_LOT_ALERT_STATUSES),
  detectedAt: z.string(),
  decidedAt: z.string().nullable(),
  sku: z.string().nullable(),
  lotStatuses: z.array(z.object({ organizationName: z.string().nullable(), status: z.string().nullable() })),
  countries: z.array(z.object({ country: z.string(), claims: z.number().int() })),
  claims: z.array(z.object({
    claimId: z.string(),
    claimNumber: z.string().nullable(),
    status: z.string(),
    country: z.string().nullable(),
    customerName: z.string().nullable(),
    organizationId: z.string(),
  })),
  workflow: z.object({ instanceId: z.string(), status: z.string(), currentStepId: z.string().nullable() }).nullable(),
  milestones: z.array(z.object({ key: z.string(), label: z.string(), order: z.number(), reached: z.boolean(), reachedAt: z.string().nullable() })),
  evidence: lotQualityEvidenceSchema.nullable(),
  actions: lotQualityActionsSchema.nullable(),
  decisions: z.record(z.string(), z.enum(['approve', 'reject'])).nullable(),
  pendingTaskId: z.string().nullable(),
  pendingTaskOrganization: z.object({ id: z.string(), name: z.string().nullable() }).nullable().default(null),
  viewerUserId: z.string().nullable().optional(),
  viewerOrganizationId: z.string().nullable().optional(),
  agentRuns: z.array(z.object({
    runId: z.string(),
    agentId: z.string(),
    status: z.string(),
    completedAt: z.string().nullable(),
    latencyMs: z.number().nullable(),
    href: z.string(),
  })).default([]),
})

export type NordisLotAlertView = z.infer<typeof nordisLotAlertViewSchema>

export const nordisLotAlertListSchema = z.object({
  items: z.array(z.object({
    alertId: z.string(),
    lotNumber: z.string(),
    status: z.enum(NORDIS_LOT_ALERT_STATUSES),
    detectedAt: z.string(),
    claimCount: z.number().int(),
    countries: z.array(z.string()),
  })),
})

export const NORDIS_AUDIT_ENTRY_KINDS = ['agent_run', 'gate', 'human_decision', 'proposal_disposition', 'command'] as const

export const nordisAuditEntrySchema = z.object({
  at: z.string(),
  kind: z.enum(NORDIS_AUDIT_ENTRY_KINDS),
  title: z.string(),
  detail: z.string().nullable(),
  actor: z.string().nullable(),
  href: z.string().nullable(),
  runId: z.string().nullable().optional(),
  agentId: z.string().nullable().optional(),
  toolNames: z.array(z.string()).optional(),
  status: z.string().nullable().optional(),
  model: z.string().nullable().optional(),
  durationMs: z.number().nullable().optional(),
  tokens: z.number().nullable().optional(),
  ruleIds: z.array(z.string()).optional(),
  route: z.string().nullable().optional(),
  gateScope: z.enum(['claim', 'remedy']).nullable().optional(),
  taskName: z.string().nullable().optional(),
  taskStatus: z.string().nullable().optional(),
  formData: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).nullable().optional(),
  commandId: z.string().nullable().optional(),
  disposition: z.string().nullable().optional(),
  proposedKey: z.string().nullable().optional(),
  proposedValue: z.string().nullable().optional(),
})

export type NordisAuditEntry = z.infer<typeof nordisAuditEntrySchema>

export const nordisClaimAuditSchema = z.object({
  claimId: z.string(),
  claimNumber: z.string().nullable(),
  entries: z.array(nordisAuditEntrySchema),
})

export const nordisTraceSummarySchema = z.object({
  runs: z.array(z.object({
    runId: z.string(),
    agentId: z.string(),
    status: z.string(),
    startedAt: z.string().nullable(),
    latencyMs: z.number().nullable(),
    tokens: z.number().nullable(),
    checked: z.array(z.string()),
    proposed: z.string().nullable(),
    href: z.string(),
    completedAt: z.string().nullable().optional(),
    model: z.string().nullable().optional(),
    toolCallCount: z.number().int().optional(),
    proposedKey: z.string().nullable().optional(),
    proposedValue: z.string().nullable().optional(),
  })),
})

export type NordisTraceSummary = z.infer<typeof nordisTraceSummarySchema>

export const nordisDashboardSchema = z.object({
  demoData: z.literal(true),
  claimCount: z.number().int(),
  decidedCount: z.number().int(),
  avgHoursToDecision: z.number().nullable(),
  applicationErrorShare: z.number().nullable(),
  creditNotesAvoidedValue: z.number(),
  activeLotAlerts: z.number().int(),
  goodwillOffers: z.number().int(),
  goodwillSalesValue: z.number(),
  currency: z.string(),
  byStatus: z.array(z.object({ status: z.string(), count: z.number().int() })),
  byCountry: z.array(z.object({ country: z.string(), count: z.number().int() })),
})

export type NordisDashboard = z.infer<typeof nordisDashboardSchema>

export const nordisGoodwillRecordSchema = z.object({
  claimId: z.string(),
  customerId: z.string().nullable(),
  sku: z.string(),
  discountPct: z.number(),
  validUntil: z.string(),
  estimatedOrderValue: z.number(),
  currency: z.string(),
  grantedAt: z.string(),
})

export type NordisGoodwillRecord = z.infer<typeof nordisGoodwillRecordSchema>

export const nordisClaimListFactSchema = z.object({
  claimId: z.string(),
  country: z.string().nullable(),
  sku: z.string().nullable(),
  lotNumber: z.string().nullable(),
  milestone: z.string().nullable(),
  waitingForMe: z.boolean(),
})

export type NordisClaimListFact = z.infer<typeof nordisClaimListFactSchema>

export const nordisClaimListFactsResponseSchema = z.object({ items: z.array(nordisClaimListFactSchema) })

export const nordisClaimListFactsQuerySchema = z.object({
  ids: z.string().transform((value) => value.split(',').map((entry) => entry.trim()).filter(Boolean)).pipe(z.array(z.string().uuid()).min(1).max(100)),
})
