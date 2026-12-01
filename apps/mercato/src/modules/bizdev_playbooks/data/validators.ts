import { z } from 'zod'

export const STRATEGY_STATUSES = ['active', 'archived'] as const
export const STRATEGY_VERSION_STATUSES = ['draft', 'published', 'superseded'] as const
export const HOOK_STATUSES = ['draft', 'live', 'retired'] as const
export const HOOK_CHANNELS = ['linkedin_connection_note', 'linkedin_dm', 'email', 'intro_request'] as const
export const WARMTH_LEVELS = ['advocate', 'ally', 'acquaintance', 'connected', 'cold'] as const

export const LIMITS = {
  strategyName: 200,
  strategyDescription: 2000,
  segment: 500,
  industry: 100,
  industries: 30,
  geographies: 50,
  sizeMax: 10_000_000,
  targetSeats: 10,
  seatTitle: 200,
  seatSeniority: 100,
  seatDepartment: 100,
  triggers: 10,
  triggerKey: 120,
  triggerLabel: 200,
  triggerMaxAgeDays: 3650,
  changelog: 1000,
  hookTitle: 200,
  caseSummary: 2000,
  caseUrl: 2000,
  figures: 10,
  figureKey: 60,
  figureLabel: 200,
  figureValue: 60,
  figureUnit: 30,
  messageTemplate: 1200,
  priority: 1000,
  conditionJsonBytes: 20_000,
} as const

export const strategyStatusSchema = z.enum(STRATEGY_STATUSES)
export const strategyVersionStatusSchema = z.enum(STRATEGY_VERSION_STATUSES)
export const hookStatusSchema = z.enum(HOOK_STATUSES)
export const hookChannelSchema = z.enum(HOOK_CHANNELS)
export const warmthLevelSchema = z.enum(WARMTH_LEVELS)

export type StrategyStatus = z.infer<typeof strategyStatusSchema>
export type StrategyVersionStatus = z.infer<typeof strategyVersionStatusSchema>
export type HookStatus = z.infer<typeof hookStatusSchema>
export type HookChannel = z.infer<typeof hookChannelSchema>
export type WarmthLevel = z.infer<typeof warmthLevelSchema>

const uuid = z.string().uuid()

export const targetSeatSchema = z.object({
  title: z.string().trim().min(1).max(LIMITS.seatTitle),
  seniority: z.string().trim().max(LIMITS.seatSeniority).nullable().optional(),
  department: z.string().trim().max(LIMITS.seatDepartment).nullable().optional(),
  priority: z.number().int().min(1).max(5),
})

export const TRIGGER_KEY_PATTERN = /^[a-z0-9_]+(:[a-z0-9_]+)?$/

export const strategyTriggerSchema = z.object({
  key: z.string().trim().min(1).max(LIMITS.triggerKey).regex(TRIGGER_KEY_PATTERN, 'bizdev_playbooks.errors.triggerKeyFormat'),
  label: z.string().trim().min(1).max(LIMITS.triggerLabel),
  maxAgeDays: z.number().int().min(1).max(LIMITS.triggerMaxAgeDays),
})

export const strategyWeightsSchema = z
  .object({
    fit: z.number().int().min(0).max(100),
    warmth: z.number().int().min(0).max(100),
    timing: z.number().int().min(0).max(100),
  })
  .refine((weights) => weights.fit + weights.warmth + weights.timing === 100, {
    message: 'bizdev_playbooks.errors.weightsSum',
  })

export const bandThresholdsSchema = z
  .object({
    hot: z.number().int().min(1).max(100),
    warm: z.number().int().min(1).max(100),
  })
  .refine((thresholds) => thresholds.warm > 0 && thresholds.warm < thresholds.hot && thresholds.hot <= 100, {
    message: 'bizdev_playbooks.errors.thresholdsOrder',
  })

const industrySchema = z.string().trim().min(1).max(LIMITS.industry).transform((value) => value.toLowerCase())
const geographySchema = z
  .string()
  .trim()
  .transform((value) => value.toUpperCase())
  .pipe(z.string().regex(/^[A-Z]{2}$/, 'bizdev_playbooks.errors.geographyFormat'))

const sizeSchema = z.number().int().min(0).max(LIMITS.sizeMax).nullable()

export const strategyVersionContentShape = {
  segment: z.string().trim().max(LIMITS.segment),
  industries: z.array(industrySchema).max(LIMITS.industries),
  sizeMin: sizeSchema,
  sizeMax: sizeSchema,
  geographies: z.array(geographySchema).max(LIMITS.geographies),
  targetSeats: z.array(targetSeatSchema).max(LIMITS.targetSeats),
  triggers: z.array(strategyTriggerSchema).max(LIMITS.triggers),
  weights: strategyWeightsSchema,
  bandThresholds: bandThresholdsSchema,
  confidenceThreshold: z.number().min(0).max(1),
}

function checkSizeRange(
  value: { sizeMin?: number | null; sizeMax?: number | null },
  ctx: z.RefinementCtx,
): void {
  if (typeof value.sizeMin === 'number' && typeof value.sizeMax === 'number' && value.sizeMin > value.sizeMax) {
    ctx.addIssue({ code: 'custom', path: ['sizeMax'], message: 'bizdev_playbooks.errors.sizeRange' })
  }
}

function checkUniqueTriggerKeys(value: { triggers?: Array<{ key: string }> }, ctx: z.RefinementCtx): void {
  if (!value.triggers) return
  const seen = new Set<string>()
  for (const trigger of value.triggers) {
    if (seen.has(trigger.key)) {
      ctx.addIssue({ code: 'custom', path: ['triggers'], message: 'bizdev_playbooks.errors.duplicateTriggerKey' })
      return
    }
    seen.add(trigger.key)
  }
}

export const strategyVersionContentSchema = z
  .object(strategyVersionContentShape)
  .superRefine((value, ctx) => {
    checkSizeRange(value, ctx)
    checkUniqueTriggerKeys(value, ctx)
  })

export type StrategyVersionContent = z.infer<typeof strategyVersionContentSchema>
export type TargetSeat = z.infer<typeof targetSeatSchema>
export type StrategyTrigger = z.infer<typeof strategyTriggerSchema>
export type StrategyWeights = z.infer<typeof strategyWeightsSchema>
export type BandThresholds = z.infer<typeof bandThresholdsSchema>

export const publishableVersionContentSchema = strategyVersionContentSchema.superRefine((value, ctx) => {
  if (!value.segment.trim()) {
    ctx.addIssue({ code: 'custom', path: ['segment'], message: 'bizdev_playbooks.errors.segmentRequired' })
  }
})

export const DEFAULT_VERSION_CONTENT: StrategyVersionContent = {
  segment: '',
  industries: [],
  sizeMin: null,
  sizeMax: null,
  geographies: [],
  targetSeats: [],
  triggers: [],
  weights: { fit: 40, warmth: 30, timing: 30 },
  bandThresholds: { hot: 70, warm: 45 },
  confidenceThreshold: 0.7,
}

const partialContentShape = {
  segment: strategyVersionContentShape.segment.optional(),
  industries: strategyVersionContentShape.industries.optional(),
  sizeMin: strategyVersionContentShape.sizeMin.optional(),
  sizeMax: strategyVersionContentShape.sizeMax.optional(),
  geographies: strategyVersionContentShape.geographies.optional(),
  targetSeats: strategyVersionContentShape.targetSeats.optional(),
  triggers: strategyVersionContentShape.triggers.optional(),
  weights: strategyVersionContentShape.weights.optional(),
  bandThresholds: strategyVersionContentShape.bandThresholds.optional(),
  confidenceThreshold: strategyVersionContentShape.confidenceThreshold.optional(),
}

export const strategyCreateSchema = z
  .object({
    id: uuid.optional(),
    name: z.string().trim().min(1).max(LIMITS.strategyName),
    description: z.string().trim().max(LIMITS.strategyDescription).nullable().optional(),
    managerUserId: uuid.nullable().optional(),
    ...partialContentShape,
  })
  .superRefine((value, ctx) => {
    checkSizeRange(value, ctx)
    checkUniqueTriggerKeys(value, ctx)
  })

export const strategyUpdateSchema = z.object({
  id: uuid,
  name: z.string().trim().min(1).max(LIMITS.strategyName).optional(),
  description: z.string().trim().max(LIMITS.strategyDescription).nullable().optional(),
  managerUserId: uuid.nullable().optional(),
})

export const strategyArchiveSchema = z.object({
  id: uuid,
  archived: z.boolean().default(true),
})

export const strategyVersionCreateDraftSchema = z.object({
  strategyId: uuid,
})

export const strategyVersionUpdateSchema = z
  .object({
    id: uuid,
    changelog: z.string().trim().max(LIMITS.changelog).nullable().optional(),
    ...partialContentShape,
  })
  .superRefine((value, ctx) => {
    checkSizeRange(value, ctx)
    checkUniqueTriggerKeys(value, ctx)
  })

export const strategyVersionPublishSchema = z.object({
  id: uuid,
  changelog: z.string().trim().max(LIMITS.changelog).nullable().optional(),
})

export type StrategyCreateInput = z.infer<typeof strategyCreateSchema>
export type StrategyUpdateInput = z.infer<typeof strategyUpdateSchema>
export type StrategyVersionUpdateInput = z.infer<typeof strategyVersionUpdateSchema>

export const FIGURE_KEY_PATTERN = /^[a-z][a-z0-9_]*$/

export const publishedFigureSchema = z.object({
  key: z.string().trim().min(1).max(LIMITS.figureKey).regex(FIGURE_KEY_PATTERN, 'bizdev_playbooks.errors.figureKeyFormat'),
  label: z.string().trim().min(1).max(LIMITS.figureLabel),
  value: z.string().trim().min(1).max(LIMITS.figureValue),
  unit: z.string().trim().max(LIMITS.figureUnit).nullable().optional(),
})

export type PublishedFigure = z.infer<typeof publishedFigureSchema>

export type ConditionLeaf = {
  field: string
  operator: string
  value?: unknown
  valueField?: string
}

export type ConditionGroup = {
  operator: 'AND' | 'OR' | 'NOT'
  rules: ConditionNode[]
}

export type ConditionNode = ConditionLeaf | ConditionGroup

const conditionLeafSchema = z.object({
  field: z.string().trim().min(1).max(200),
  operator: z.string().trim().min(1).max(20),
  value: z.unknown().optional(),
  valueField: z.string().trim().max(200).optional(),
})

export const conditionNodeSchema: z.ZodType<ConditionNode> = z.lazy(() =>
  z.union([
    z.object({
      operator: z.enum(['AND', 'OR', 'NOT']),
      rules: z.array(conditionNodeSchema).max(50),
    }),
    conditionLeafSchema,
  ]),
)

export const conditionExpressionSchema = conditionNodeSchema.refine(
  (value) => JSON.stringify(value).length <= LIMITS.conditionJsonBytes,
  { message: 'bizdev_playbooks.errors.conditionTooLarge' },
)

const caseUrlSchema = z
  .string()
  .trim()
  .max(LIMITS.caseUrl)
  .url()
  .refine((value) => /^https?:\/\//i.test(value), { message: 'bizdev_playbooks.errors.caseUrlScheme' })

function checkUniqueFigureKeys(value: { publishedFigures?: Array<{ key: string }> }, ctx: z.RefinementCtx): void {
  if (!value.publishedFigures) return
  const seen = new Set<string>()
  for (const figure of value.publishedFigures) {
    if (seen.has(figure.key)) {
      ctx.addIssue({ code: 'custom', path: ['publishedFigures'], message: 'bizdev_playbooks.errors.duplicateFigureKey' })
      return
    }
    seen.add(figure.key)
  }
}

function checkUniqueChannels(value: { channels?: string[] }, ctx: z.RefinementCtx): void {
  if (!value.channels) return
  if (new Set(value.channels).size !== value.channels.length) {
    ctx.addIssue({ code: 'custom', path: ['channels'], message: 'bizdev_playbooks.errors.duplicateChannel' })
  }
}

const hookFieldsShape = {
  strategyId: uuid.nullable().optional(),
  title: z.string().trim().min(1).max(LIMITS.hookTitle),
  caseSummary: z.string().trim().max(LIMITS.caseSummary).nullable().optional(),
  publishedCaseUrl: caseUrlSchema.nullable().optional(),
  publishedFigures: z.array(publishedFigureSchema).max(LIMITS.figures).optional(),
  messageTemplate: z.string().max(LIMITS.messageTemplate).nullable().optional(),
  channels: z.array(hookChannelSchema).max(HOOK_CHANNELS.length).optional(),
  useWhen: conditionExpressionSchema.nullable().optional(),
  dontUseWhen: conditionExpressionSchema.nullable().optional(),
  priority: z.number().int().min(-LIMITS.priority).max(LIMITS.priority).optional(),
}

export const hookCreateSchema = z
  .object({ id: uuid.optional(), ...hookFieldsShape })
  .superRefine((value, ctx) => {
    checkUniqueFigureKeys(value, ctx)
    checkUniqueChannels(value, ctx)
  })

export const hookUpdateSchema = z
  .object({
    id: uuid,
    ...hookFieldsShape,
    title: hookFieldsShape.title.optional(),
  })
  .superRefine((value, ctx) => {
    checkUniqueFigureKeys(value, ctx)
    checkUniqueChannels(value, ctx)
  })

export const hookSetStatusSchema = z.object({
  id: uuid,
  status: hookStatusSchema,
})

export type HookCreateInput = z.infer<typeof hookCreateSchema>
export type HookUpdateInput = z.infer<typeof hookUpdateSchema>

export const matchFactSchema = z.object({
  value: z.string().max(2000),
  observedAt: z.string().max(40),
  ageDays: z.number().min(0),
})

export const matchContextBaseSchema = z.object({
  company: z.object({
    industry: z.string().max(200).nullable(),
    headcount: z.number().int().min(0).nullable(),
    country: z.string().max(10).nullable(),
    isCustomer: z.boolean(),
  }),
  facts: z.record(z.string().max(200), matchFactSchema),
  triggers: z.array(z.object({ key: z.string().max(200), ageDays: z.number().min(0) })).max(100),
  person: z.object({
    seat: z.string().max(200).nullable(),
    seniority: z.string().max(100).nullable(),
    warmthLevel: warmthLevelSchema.nullable(),
  }),
})

export const matchContextSchema = matchContextBaseSchema.extend({ channel: hookChannelSchema })

export type MatchContextBase = z.infer<typeof matchContextBaseSchema>
export type MatchContext = z.infer<typeof matchContextSchema>

export const hookMatchRequestSchema = z
  .object({
    prospectId: uuid.optional(),
    channel: hookChannelSchema,
    strategyId: uuid.nullable().optional(),
    context: matchContextBaseSchema.optional(),
  })
  .refine((value) => Boolean(value.prospectId) || Boolean(value.context), {
    message: 'bizdev_playbooks.errors.matchSubjectRequired',
  })

export type HookMatchRequest = z.infer<typeof hookMatchRequestSchema>
