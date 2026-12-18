import { generateObject } from 'ai'
import { z } from 'zod'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { PANEL_PRODUCTS, SALES_REP, type PanelIndex } from './constants'
import type { AgentMode, ExtractedRequest, OrderCalculation } from './types'

const logger = createLogger('crm_demo').child({ component: 'agent' })

const LLM_TIMEOUT_MS = 25000

export const REQUIRED_FIELDS = ['areaM2', 'panel', 'pitchDeg', 'ridgeM', 'city'] as const
export type RequiredField = (typeof REQUIRED_FIELDS)[number]

export const FIELD_LABELS: Record<RequiredField, string> = {
  areaM2: 'roof area',
  panel: 'panel type',
  pitchDeg: 'roof pitch',
  ridgeM: 'ridge length',
  city: 'delivery city',
}

function parseNumber(raw: string | undefined): number | null {
  if (!raw) return null
  const value = Number(raw.replace(',', '.'))
  return Number.isFinite(value) ? value : null
}

function detectPanel(text: string): PanelIndex | null {
  const lower = text.toLowerCase()
  if (/insulat|sandwich|pir\b/.test(lower)) return 2
  if (/trapez/.test(lower)) return 1
  if (/standing seam|seam steel/.test(lower)) return 0
  if (/warehouse|cladding/.test(lower)) return 1
  return null
}

export function scriptedExtract(body: string, fallbackCity: string | null): ExtractedRequest {
  const area = parseNumber(body.match(/(\d+(?:[.,]\d+)?)\s*(?:m²|m2|sq\.? ?m|square met)/i)?.[1])
  const pitch = parseNumber(body.match(/(?:pitch|slope)(?: is| of)?\s*(\d+(?:[.,]\d+)?)\s*°/i)?.[1] ?? body.match(/(\d+(?:[.,]\d+)?)\s*°/)?.[1])
  const ridge = parseNumber(body.match(/(\d+(?:[.,]\d+)?)\s*(?:m|metres|meters)\s+(?:of\s+)?(?:matching\s+)?ridge/i)?.[1])
  const cityMatch = body.match(/delivery to (?:site in )?([A-Z][a-zA-Z]+)/) ?? body.match(/\bin ([A-Z][a-zA-Z]+)\b/)
  const siteMatch = body.match(/(?:roof at|price [^.]*? for) ([^.?]+?)(?: in [A-Z][a-zA-Z]+)?[?.]/)
  const question = /extra material|allow(?:ance)? for cuts|cutting/i.test(body)
    ? 'How much extra material is allowed for cuts?'
    : null
  return {
    panel: detectPanel(body),
    areaM2: area,
    pitchDeg: pitch,
    ridgeM: ridge,
    city: cityMatch?.[1] ?? fallbackCity,
    site: siteMatch?.[1]?.trim() ?? null,
    question,
  }
}

export function missingFields(extracted: ExtractedRequest): RequiredField[] {
  return REQUIRED_FIELDS.filter((field) => extracted[field] === null || extracted[field] === undefined)
}

export function missingRequestText(contactName: string, subject: string, missing: RequiredField[]): string {
  const firstName = contactName.split(' ')[0]
  const asks: string[] = []
  if (missing.includes('pitchDeg')) asks.push('the roof pitch in degrees')
  if (missing.includes('areaM2')) asks.push('the total roof surface in m²')
  if (missing.includes('ridgeM')) asks.push('the ridge length in metres')
  if (missing.includes('panel')) asks.push('the panel type you prefer')
  if (missing.includes('city')) asks.push('the delivery city')
  const list = asks.length > 1 ? `${asks.slice(0, -1).join(', ')} and ${asks[asks.length - 1]}` : asks[0] ?? 'a few details'
  return `Hi ${firstName},\n\nThanks for your request about "${subject}". To price it correctly, could you send ${list}?\n\nAs soon as I have it, I'll send the quote with a PDF.\n\nBest,\n${SALES_REP.name}`
}

const money = (value: number, currency: string) =>
  new Intl.NumberFormat('en-IE', { style: 'currency', currency }).format(value)

export type ReplyInput = {
  contactName: string
  quoteNumber: string
  site: string
  city: string
  subject: string
  extracted: ExtractedRequest
  calculation: OrderCalculation
}

export function scriptedReply(input: ReplyInput): { subject: string; body: string } {
  const firstName = input.contactName.split(' ')[0]
  const calc = input.calculation
  const panel = input.extracted.panel ?? 0
  const ridge = input.extracted.ridgeM ?? 0
  const body = `Hi ${firstName},\n\nI've attached quote ${input.quoteNumber} for ${input.site} in ${input.city}. The total is ${money(calc.net, calc.currency)} before VAT, including ${ridge} m of ridge caps${calc.hasKit ? ', the listed accessories' : ''} and delivery.\n\nFor ${input.extracted.areaM2} m² of roof at ${input.extracted.pitchDeg}°, I've allowed ${calc.allowancePct}% for cuts. We've quoted ${calc.quantityM2} m² of ${PANEL_PRODUCTS[panel].toLowerCase()}.\n\nThe quote is valid for ${calc.validityDays} days. Would you like me to check delivery dates?\n\nBest,\n${SALES_REP.name}`
  return { subject: `Re: ${input.subject}`, body }
}

const extractionSchema = z.object({
  panel: z.enum(['standing_seam', 'trapezoidal', 'insulated', 'unknown']),
  areaM2: z.number().nullable(),
  pitchDeg: z.number().nullable(),
  ridgeM: z.number().nullable(),
  city: z.string().nullable(),
  site: z.string().nullable(),
  question: z.string().nullable(),
})

const replySchema = z.object({ subject: z.string(), body: z.string() })

const PANEL_FROM_LLM: Record<string, PanelIndex | null> = { standing_seam: 0, trapezoidal: 1, insulated: 2, unknown: null }

type AiModel = Parameters<typeof generateObject>[0]['model']

async function resolveModel(): Promise<AiModel> {
  const { resolveConfiguredStructuredModel } = await import('@open-mercato/core/modules/inbox_ops/lib/llmProvider')
  const { model } = await resolveConfiguredStructuredModel({ moduleId: 'crm_demo' })
  return model as AiModel
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let handle: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    handle = setTimeout(() => reject(new Error(`[internal] LLM call timed out after ${ms}ms`)), ms)
  })
  try {
    return await Promise.race([promise, timeout])
  } finally {
    if (handle) clearTimeout(handle)
  }
}

const OPENAI_OPTIONS = { openai: { strictJsonSchema: false } }

export async function llmExtract(body: string, fallbackCity: string | null): Promise<ExtractedRequest> {
  const model = await resolveModel()
  const result = await withTimeout(
    generateObject({
      model,
      schema: extractionSchema,
      temperature: 0,
      providerOptions: OPENAI_OPTIONS,
      system:
        'You are an estimator assistant at a roof panel manufacturer. Extract the roof measurements from a customer e-mail. Use null for anything the customer did not state explicitly – never guess. panel: standing_seam, trapezoidal, insulated (sandwich/PIR/wool) or unknown. areaM2 = roof surface in square metres, pitchDeg = roof pitch in degrees, ridgeM = ridge cap length in metres, city = delivery city, site = the project or building name as written, question = any explicit question the customer asked (null if none).',
      prompt: body,
    }),
    LLM_TIMEOUT_MS,
  )
  const object = result.object
  return {
    panel: PANEL_FROM_LLM[object.panel] ?? null,
    areaM2: object.areaM2,
    pitchDeg: object.pitchDeg,
    ridgeM: object.ridgeM,
    city: object.city ?? fallbackCity,
    site: object.site,
    question: object.question,
  }
}

export async function llmReply(input: ReplyInput & { inboundBody: string }): Promise<{ subject: string; body: string }> {
  const model = await resolveModel()
  const calc = input.calculation
  const facts = {
    quoteNumber: input.quoteNumber,
    totalBeforeVat: money(calc.net, calc.currency),
    allowanceForCutsPct: calc.allowancePct,
    quotedPanelAreaM2: calc.quantityM2,
    roofAreaM2: input.extracted.areaM2,
    pitchDeg: input.extracted.pitchDeg,
    ridgeCapsM: input.extracted.ridgeM,
    product: PANEL_PRODUCTS[input.extracted.panel ?? 0],
    validityDays: calc.validityDays,
    lines: calc.lines.map((line) => `${line.label}: ${line.qty} ${line.unit} × ${line.unitPrice} = ${line.amount}`),
  }
  const result = await withTimeout(
    generateObject({
      model,
      schema: replySchema,
      temperature: 0.3,
      providerOptions: OPENAI_OPTIONS,
      system: `You write short, warm, factual B2B e-mail replies for ${SALES_REP.name}, a salesperson at a roof panel manufacturer. The quote PDF is attached. Use only the facts provided – never invent prices or numbers. Answer the customer's explicit question if there is one (e.g. explain the allowance for cuts). Plain text, greeting with the customer's first name, 4–7 sentences, sign as ${SALES_REP.name}. Subject: "Re: " + original subject.`,
      prompt: `Original subject: ${input.subject}\nCustomer: ${input.contactName}\n\nCustomer e-mail:\n${input.inboundBody}\n\nQuote facts (JSON):\n${JSON.stringify(facts, null, 2)}`,
    }),
    LLM_TIMEOUT_MS,
  )
  return { subject: result.object.subject || `Re: ${input.subject}`, body: result.object.body }
}

export function isLlmConfigured(): boolean {
  return Boolean(
    process.env.OPENAI_API_KEY || process.env.ANTHROPIC_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY || process.env.OPENROUTER_API_KEY,
  )
}

export async function runExtraction(mode: AgentMode, body: string, fallbackCity: string | null): Promise<{ extracted: ExtractedRequest; note: string | null }> {
  if (mode === 'llm') {
    try {
      return { extracted: await llmExtract(body, fallbackCity), note: null }
    } catch (err) {
      logger.warn('LLM extraction failed, falling back to the scripted agent', { err: err instanceof Error ? err.message : String(err) })
      return { extracted: scriptedExtract(body, fallbackCity), note: 'LLM unavailable – scripted agent used' }
    }
  }
  return { extracted: scriptedExtract(body, fallbackCity), note: null }
}

export async function runReplyWriter(mode: AgentMode, input: ReplyInput & { inboundBody: string }): Promise<{ subject: string; body: string; note: string | null }> {
  if (mode === 'llm') {
    try {
      return { ...(await llmReply(input)), note: null }
    } catch (err) {
      logger.warn('LLM reply failed, falling back to the scripted agent', { err: err instanceof Error ? err.message : String(err) })
      return { ...scriptedReply(input), note: 'LLM unavailable – scripted agent used' }
    }
  }
  return { ...scriptedReply(input), note: null }
}
