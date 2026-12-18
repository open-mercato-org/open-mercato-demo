import { z } from 'zod'

export const ASSISTANT_INTENTS = ['add_workflow', 'priorities', 'edit_pricing', 'unknown'] as const
export type AssistantIntent = (typeof ASSISTANT_INTENTS)[number]

export const PRICING_ALLOWANCE_KEY = 'high'
export const PRICING_ALLOWANCE_DEFAULT_PROPOSAL = 12
export const PRICING_ALLOWANCE_ALTERNATE_PROPOSAL = 10

export const PRIORITY_VIEW_PATH = '/backend/crm-demo/priority'
export const WORKFLOW_DRAFTS_PATH = '/backend/crm-demo/workflows?tab=drafts'
export const PRICING_ENGINE_PATH = '/backend/crm-demo/pricing'

export const assistantRequestSchema = z.object({
  message: z.string().trim().min(1).max(400),
  intent: z.enum(['add_workflow', 'priorities', 'edit_pricing']).optional(),
})
export type AssistantRequest = z.infer<typeof assistantRequestSchema>

export const assistantApplySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('add_workflow') }),
  z.object({ action: z.literal('priorities') }),
  z.object({
    action: z.literal('edit_pricing'),
    key: z.literal(PRICING_ALLOWANCE_KEY),
    value: z.number().finite().min(0).max(100),
    rulesVersion: z.number().int().optional(),
  }),
])
export type AssistantApplyInput = z.infer<typeof assistantApplySchema>

export const priorityReasonSchema = z.enum(['reply', 'incomplete', 'draft'])
export type PriorityReason = z.infer<typeof priorityReasonSchema>

export const priorityItemSchema = z.object({
  orderId: z.string(),
  dealId: z.string().nullable(),
  companyName: z.string(),
  reason: priorityReasonSchema,
  quoteNumber: z.string().nullable(),
  quoteTotal: z.number().nullable(),
})
export type PriorityItem = z.infer<typeof priorityItemSchema>

export const prioritySummarySchema = z.object({
  count: z.number().int(),
  reasons: z.object({ reply: z.number().int(), incomplete: z.number().int(), draft: z.number().int() }),
  items: z.array(priorityItemSchema),
  threshold: z.number(),
  currency: z.string(),
})
export type PrioritySummary = z.infer<typeof prioritySummarySchema>

export const pricingProposalSchema = z.object({
  key: z.string(),
  pitch: z.number(),
  before: z.number(),
  after: z.number(),
  amountBefore: z.number(),
  amountAfter: z.number(),
  currency: z.string(),
  rulesVersion: z.number().int(),
})
export type PricingProposal = z.infer<typeof pricingProposalSchema>

export const assistantReplySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('workflow_proposal'), source: z.enum(['scripted', 'llm']) }),
  z.object({ kind: z.literal('workflow_exists'), source: z.enum(['scripted', 'llm']), draftId: z.string() }),
  z.object({
    kind: z.literal('priorities'),
    source: z.enum(['scripted', 'llm']),
    priorityViewEnabled: z.boolean(),
    summary: prioritySummarySchema,
  }),
  z.object({ kind: z.literal('pricing_proposal'), source: z.enum(['scripted', 'llm']), proposal: pricingProposalSchema }),
  z.object({
    kind: z.literal('pricing_info'),
    source: z.enum(['scripted', 'llm']),
    reason: z.enum(['unchanged', 'invalid', 'rejected']),
    value: z.number().nullable(),
    pitch: z.number(),
    detail: z.string().nullable(),
  }),
  z.object({ kind: z.literal('unknown'), source: z.enum(['scripted', 'llm']) }),
])
export type AssistantReply = z.infer<typeof assistantReplySchema>

export const assistantApplyResultSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('add_workflow'), draftId: z.string().nullable(), created: z.boolean() }),
  z.object({ action: z.literal('priorities'), created: z.boolean(), summary: prioritySummarySchema }),
  z.object({ action: z.literal('edit_pricing'), key: z.string(), value: z.number(), pitch: z.number(), rulesVersion: z.number().int() }),
])
export type AssistantApplyResult = z.infer<typeof assistantApplyResultSchema>

export const llmIntentSchema = z.object({
  intent: z.enum(ASSISTANT_INTENTS),
  percent: z.number().nullable(),
})
export type LlmIntent = z.infer<typeof llmIntentSchema>

export type IntentMatch = { intent: AssistantIntent; percent: number | null }

export function normalizePrompt(message: string): string {
  return message
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ł/g, 'l')
}

const WORKFLOW_PATTERN = /workflow|automation|automaty|follow[ -]?up|reminder|przypom|przeplyw/
const PRIORITY_PATTERN = /priorit|priorytet|lead|uwag|attention|wazne|podsum|klien|customer|deal|szanse/
const PRICING_PATTERN = /pric|wycen|cen|naddat|zapas|allowance|cutting|odpad|docin/

export function extractPercent(message: string): number | null {
  const matches = message.match(/(\d+(?:[.,]\d+)?)\s*%/g)
  if (!matches || matches.length === 0) return null
  const last = matches[matches.length - 1]
  const value = Number(last.replace('%', '').replace(',', '.').trim())
  return Number.isFinite(value) ? value : null
}

export function matchAssistantIntent(message: string): IntentMatch {
  const text = normalizePrompt(message)
  const percent = extractPercent(message)
  if (WORKFLOW_PATTERN.test(text)) return { intent: 'add_workflow', percent: null }
  if (PRIORITY_PATTERN.test(text)) return { intent: 'priorities', percent: null }
  if (PRICING_PATTERN.test(text)) return { intent: 'edit_pricing', percent }
  return { intent: 'unknown', percent: null }
}

export function isValidAllowance(value: number): boolean {
  if (!Number.isFinite(value) || value < 0 || value > 100) return false
  return Math.abs(value * 10 - Math.round(value * 10)) < 0.00001
}

export function proposedAllowance(current: number, requested: number | null): number {
  if (requested !== null) return requested
  return current === PRICING_ALLOWANCE_DEFAULT_PROPOSAL ? PRICING_ALLOWANCE_ALTERNATE_PROPOSAL : PRICING_ALLOWANCE_DEFAULT_PROPOSAL
}

export const LLM_INTENT_SYSTEM_PROMPT = [
  'You route requests typed into the Ask AI panel of a roofing CRM demo. The user may write in English or Polish.',
  'Classify the request into exactly one intent:',
  '- add_workflow: add/create a workflow, automation, follow-up or reminder after a quote is sent.',
  '- priorities: which leads, deals or customers need attention, what is important, priorities, a summary of who to handle first.',
  '- edit_pricing: change the pricing engine, the cutting allowance (naddatek, zapas na docinki), price rules.',
  '- unknown: anything else.',
  'percent: for edit_pricing, the requested allowance percentage if the user gave one (e.g. "12%" -> 12), otherwise null. Always null for other intents.',
].join('\n')

type PriorityOrderLike = {
  id: string
  dealId?: string | null
  companyName: string
  quoteNumber?: string | null
  quoteTotal?: string | number | null
}

function totalOrNull(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

export function buildPrioritySummary(
  entries: ReadonlyArray<{ order: PriorityOrderLike; reason: PriorityReason }>,
  threshold: number,
  currency: string,
): PrioritySummary {
  const reasons = { reply: 0, incomplete: 0, draft: 0 }
  const items = entries.map(({ order, reason }) => {
    reasons[reason] += 1
    return {
      orderId: order.id,
      dealId: order.dealId ?? null,
      companyName: order.companyName,
      reason,
      quoteNumber: order.quoteNumber ?? null,
      quoteTotal: totalOrNull(order.quoteTotal),
    }
  })
  return { count: items.length, reasons, items, threshold, currency }
}
