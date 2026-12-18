import { NextResponse } from 'next/server'
import { generateObject } from 'ai'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { crmDemoErrorSchema, readJsonBody, runCrmDemoRoute } from '../../lib/route'
import { getPricingRules, loadOrCreateSettings } from '../../lib/settings'
import { listOrders, priorityOrders } from '../../lib/orders'
import { isLlmConfigured } from '../../lib/agent'
import { ANNA_REQUEST, calculateQuote, validatePricingRules } from '../../lib/pricing/calculate'
import { DEFAULT_CURRENCY, PRIORITY_DRAFT_THRESHOLD } from '../../lib/constants'
import {
  LLM_INTENT_SYSTEM_PROMPT,
  PRICING_ALLOWANCE_KEY,
  assistantReplySchema,
  assistantRequestSchema,
  buildPrioritySummary,
  isValidAllowance,
  llmIntentSchema,
  matchAssistantIntent,
  proposedAllowance,
  type AssistantReply,
  type IntentMatch,
} from '../../lib/assistant'
import type { CrmDemoRouteContext } from '../../lib/route'
import type { CrmDemoSettings } from '../../data/entities'

const logger = createLogger('crm_demo').child({ component: 'assistant' })

const LLM_TIMEOUT_MS = 15000

export const metadata = { POST: { requireAuth: true, requireFeatures: ['crm_demo.view'] } }

type AiModel = Parameters<typeof generateObject>[0]['model']

async function resolveModel(): Promise<AiModel> {
  const { resolveConfiguredStructuredModel } = await import('@open-mercato/core/modules/inbox_ops/lib/llmProvider')
  const { model } = await resolveConfiguredStructuredModel({ moduleId: 'crm_demo' })
  return model as AiModel
}

async function classifyWithLlm(message: string): Promise<IntentMatch> {
  const model = await resolveModel()
  let handle: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    handle = setTimeout(() => reject(new Error(`[internal] LLM intent classification timed out after ${LLM_TIMEOUT_MS}ms`)), LLM_TIMEOUT_MS)
  })
  try {
    const result = await Promise.race([
      generateObject({
        model,
        schema: llmIntentSchema,
        temperature: 0,
        providerOptions: { openai: { strictJsonSchema: false } },
        system: LLM_INTENT_SYSTEM_PROMPT,
        prompt: message,
      }),
      timeout,
    ])
    const { intent, percent } = result.object
    return { intent, percent: intent === 'edit_pricing' && typeof percent === 'number' ? percent : null }
  } finally {
    if (handle) clearTimeout(handle)
  }
}

async function resolveIntent(message: string, settings: CrmDemoSettings): Promise<{ match: IntentMatch; source: 'scripted' | 'llm' }> {
  if (settings.agentMode === 'llm' && isLlmConfigured()) {
    try {
      return { match: await classifyWithLlm(message), source: 'llm' }
    } catch (err) {
      logger.warn('LLM intent classification failed, falling back to phrase matching', {
        err: err instanceof Error ? err.message : String(err),
      })
    }
  }
  return { match: matchAssistantIntent(message), source: 'scripted' }
}

async function pricingReply(settings: CrmDemoSettings, percent: number | null, source: 'scripted' | 'llm'): Promise<AssistantReply> {
  const rules = getPricingRules(settings)
  const current = Number(rules[PRICING_ALLOWANCE_KEY])
  const pitch = Number(rules.pitch)
  const value = proposedAllowance(current, percent)
  if (!isValidAllowance(value)) {
    return { kind: 'pricing_info', source, reason: 'invalid', value, pitch, detail: null }
  }
  if (value === current) {
    return { kind: 'pricing_info', source, reason: 'unchanged', value, pitch, detail: null }
  }
  const next = { ...rules, [PRICING_ALLOWANCE_KEY]: value }
  const problem = validatePricingRules(next)
  if (problem) return { kind: 'pricing_info', source, reason: 'rejected', value, pitch, detail: problem }
  const before = calculateQuote(ANNA_REQUEST, rules, settings.rulesVersion)
  const after = calculateQuote(ANNA_REQUEST, next, settings.rulesVersion + 1)
  return {
    kind: 'pricing_proposal',
    source,
    proposal: {
      key: PRICING_ALLOWANCE_KEY,
      pitch,
      before: current,
      after: value,
      amountBefore: before.net,
      amountAfter: after.net,
      currency: before.currency || DEFAULT_CURRENCY,
      rulesVersion: settings.rulesVersion,
    },
  }
}

async function buildReply(context: CrmDemoRouteContext, match: IntentMatch, source: 'scripted' | 'llm', settings: CrmDemoSettings): Promise<AssistantReply> {
  if (match.intent === 'add_workflow') {
    if (settings.workflowDraftId) return { kind: 'workflow_exists', source, draftId: settings.workflowDraftId }
    return { kind: 'workflow_proposal', source }
  }
  if (match.intent === 'priorities') {
    const orders = await listOrders(context.em, context.scope)
    const summary = buildPrioritySummary(priorityOrders(orders, PRIORITY_DRAFT_THRESHOLD), PRIORITY_DRAFT_THRESHOLD, DEFAULT_CURRENCY)
    return { kind: 'priorities', source, priorityViewEnabled: settings.priorityView, summary }
  }
  if (match.intent === 'edit_pricing') return pricingReply(settings, match.percent, source)
  return { kind: 'unknown', source }
}

export async function POST(req: Request) {
  return runCrmDemoRoute(req, 'assistant_failed', async ({ context, translate }) => {
    const input = await readJsonBody(req, assistantRequestSchema, translate)
    const settings = await loadOrCreateSettings(context.em, context.scope)
    const resolved = input.intent
      ? { match: { intent: input.intent, percent: null }, source: 'scripted' as const }
      : await resolveIntent(input.message, settings)
    return NextResponse.json(await buildReply(context, resolved.match, resolved.source, settings))
  })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'CRM Demo',
  summary: 'Ask AI',
  methods: {
    POST: {
      summary: 'Resolve an Ask AI request into one of the three demo operations',
      description:
        'Classifies the message (EN/PL phrase matching, or the configured LLM in "Real LLM" mode with a phrase-matching fallback) and returns a proposal: a workflow draft, the Top priority summary, a pricing rule preview, or the list of supported capabilities. Nothing is changed by this call.',
      requestBody: { contentType: 'application/json', schema: assistantRequestSchema },
      responses: [{ status: 200, description: 'Assistant proposal', schema: assistantReplySchema }],
      errors: [
        { status: 400, description: 'Invalid input', schema: crmDemoErrorSchema },
        { status: 401, description: 'Unauthorized', schema: crmDemoErrorSchema },
        { status: 500, description: 'Unexpected failure', schema: crmDemoErrorSchema },
      ],
    },
  },
}
