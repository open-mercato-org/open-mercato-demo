import { parseBooleanToken } from '@open-mercato/shared/lib/boolean'
import type { LlmProvider } from '@open-mercato/shared/lib/ai/llm-provider'
import { llmProviderRegistry } from '@open-mercato/shared/lib/ai/llm-provider-registry'
import { COMPANY_RESEARCHER_AGENT_ID, COMPANY_SCOUT_AGENT_ID, MESSAGE_DRAFTER_AGENT_ID, TEST_DOUBLES_ENV, TEST_DOUBLE_PROVIDER_ID } from '../data/constants'

type EnvLike = Record<string, string | undefined>

export const UNLABELLED_MARKER = '[unlabelled]'
export const REPAIRABLE_MARKER = '[repairable]'

export function testDoublesEnabled(env: EnvLike = process.env): boolean {
  if (parseBooleanToken(env[TEST_DOUBLES_ENV]) !== true) return false
  if (env.NODE_ENV === 'test') return true
  return parseBooleanToken(env.OM_INTEGRATION_TEST) === true
}

type PromptMessage = { role: string; content: unknown }

function textOf(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((part) => (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string' ? (part as { text: string }).text : ''))
    .join('')
}

function parseJson(text: string): Record<string, unknown> {
  const start = text.indexOf('{')
  if (start < 0) return {}
  try {
    const parsed = JSON.parse(text.slice(start)) as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(-24) || 'tc'
}

function daysAgo(now: Date, days: number): string {
  return new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10)
}

export function scriptedScoutOutput(input: Record<string, unknown>): Record<string, unknown> {
  const strategy = record(input.strategy)
  const tag = slug(String(strategy.name ?? 'strategy'))
  const geography = Array.isArray(strategy.geographies) && typeof strategy.geographies[0] === 'string' ? strategy.geographies[0] : 'DE'
  const company = (letter: string) => ({
    name: `TC Scout ${letter} ${tag}`,
    domain: `${letter.toLowerCase()}-${tag}.example.com`,
    websiteUrl: `https://${letter.toLowerCase()}-${tag}.example.com`,
    country: geography,
    industry: 'logistics',
    headcountEstimate: 640,
    whyItFits: `Logistics operator in ${geography} with about 640 employees; matches the strategy segment.`,
    sources: [{ url: `https://${letter.toLowerCase()}-${tag}.example.com/about`, title: 'About us', publishedAt: null }],
  })
  const alpha = company('Alpha')
  return {
    companies: [
      alpha,
      company('Beta'),
      { ...alpha, name: `${alpha.name} duplicate` },
      { ...company('Gamma'), sources: [{ url: 'https://www.linkedin.com/company/gamma', title: 'LinkedIn', publishedAt: null }] },
    ],
  }
}

export function scriptedResearchOutput(input: Record<string, unknown>, now: Date = new Date()): Record<string, unknown> {
  const company = record(input.company)
  const factKeys = Array.isArray(input.factKeys) ? input.factKeys.filter((key): key is string => typeof key === 'string') : []
  const base = typeof company.websiteUrl === 'string' && company.websiteUrl ? company.websiteUrl.replace(/\/+$/, '') : 'https://example.com'
  const trigger = factKeys.find((key) => key.startsWith('trigger:'))
  const strategy = record(input.strategy)
  const geography = Array.isArray(strategy.geographies) && typeof strategy.geographies[0] === 'string' ? strategy.geographies[0] : null
  const country = typeof company.country === 'string' && company.country ? company.country : geography
  const facts: Array<Record<string, unknown>> = [
    { key: 'industry', value: 'logistics', sourceUrl: `${base}/about`, observedAt: daysAgo(now, 30), confidence: 0.92, quote: 'We are a logistics company.' },
    {
      key: 'fleet_size',
      value: 'About 120 trucks',
      sourceUrl: 'https://www.crunchbase.com/organization/example',
      observedAt: daysAgo(now, 60),
      confidence: 0.9,
      quote: 'Fleet: ~120 trucks',
    },
  ]
  if (country) {
    facts.push({ key: 'hq_country', value: country, sourceUrl: `${base}/contact`, observedAt: daysAgo(now, 30), confidence: 0.9, quote: `Headquarters: ${country}` })
  }
  if (trigger) {
    facts.push({ key: trigger, value: 'A new COO was appointed', sourceUrl: `${base}/press/new-coo`, observedAt: daysAgo(now, 20), confidence: 0.9, quote: 'appointed Chief Operating Officer' })
  }
  const lastName = slug(String(company.name ?? 'company')).replace(/-/g, ' ').trim() || 'Example'
  return {
    facts,
    seats: [
      { fullName: `Anna ${lastName}`, title: 'COO', publicProfileUrl: null, rank: 1, rationale: 'Owns operations and was appointed recently.', sourceUrl: `${base}/team` },
      { fullName: `Ben ${lastName}`, title: 'CTO', publicProfileUrl: null, rank: 2, rationale: 'Owns the systems a pilot would touch.', sourceUrl: `${base}/team` },
    ],
  }
}

export function scriptedDraftOutput(input: Record<string, unknown>): Record<string, unknown> {
  const company = record(input.company)
  const hook = record(input.hook)
  const limits = record(input.limits)
  const facts = Array.isArray(input.facts) ? input.facts.map(record) : []
  const companyName = String(company.name ?? '')
  const repairing = input.repair !== null && input.repair !== undefined
  const unlabelled = companyName.includes(UNLABELLED_MARKER) || (companyName.includes(REPAIRABLE_MARKER) && !repairing)
  const figure = Array.isArray(hook.figures) && typeof hook.figures[0] === 'string' ? hook.figures[0].split(':').slice(1).join(':').trim() : ''
  const wordyFact = facts.find((fact) => typeof fact.value === 'string' && !/\d/.test(fact.value)) ?? null
  const usedFact = wordyFact ?? facts[0] ?? null
  const factLine = wordyFact && typeof wordyFact.value === 'string' ? wordyFact.value : 'your recent news'
  const body = unlabelled
    ? `Hi, congrats on ${factLine}. A similar team cut planning time by 45% last year. Open to compare notes?`
    : `Hi, congrats on ${factLine}. A similar team achieved ${figure || 'a clear result'}. Open to compare notes?`
  const maxBody = typeof limits.body === 'number' ? limits.body : 299
  return {
    subject: typeof limits.subject === 'number' ? 'Quick idea' : null,
    body: body.slice(0, maxBody),
    factsUsed: usedFact && typeof usedFact.id === 'string' ? [usedFact.id] : [],
    figuresUsed: figure ? [figure] : [],
  }
}

export function scriptedResponse(messages: readonly PromptMessage[], now: Date = new Date()): Record<string, unknown> {
  const system = messages.filter((message) => message.role === 'system').map((message) => textOf(message.content)).join('\n')
  const user = [...messages].reverse().find((message) => message.role === 'user')
  const input = parseJson(textOf(user?.content))
  if (system.includes(COMPANY_SCOUT_AGENT_ID)) return scriptedScoutOutput(input)
  if (system.includes(COMPANY_RESEARCHER_AGENT_ID)) return scriptedResearchOutput(input, now)
  if (system.includes(MESSAGE_DRAFTER_AGENT_ID)) return scriptedDraftOutput(input)
  return {}
}

const ZERO_USAGE = {
  inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 0, text: 0, reasoning: 0 },
}

type CallOptions = { prompt?: readonly PromptMessage[] }

export function createScriptedLanguageModel(modelId: string) {
  const respond = (options: CallOptions) => JSON.stringify(scriptedResponse(options.prompt ?? []))
  return {
    specificationVersion: 'v4' as const,
    provider: TEST_DOUBLE_PROVIDER_ID,
    modelId,
    supportedUrls: {},
    async doGenerate(options: CallOptions) {
      return {
        content: [{ type: 'text' as const, text: respond(options) }],
        finishReason: { unified: 'stop' as const, raw: 'stop' },
        usage: ZERO_USAGE,
        warnings: [],
      }
    },
    async doStream(options: CallOptions) {
      const text = respond(options)
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue({ type: 'stream-start', warnings: [] })
          controller.enqueue({ type: 'text-start', id: 'scripted' })
          controller.enqueue({ type: 'text-delta', id: 'scripted', delta: text })
          controller.enqueue({ type: 'text-end', id: 'scripted' })
          controller.enqueue({ type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage: ZERO_USAGE })
          controller.close()
        },
      })
      return { stream }
    },
  }
}

export const scriptedLlmProvider: LlmProvider = {
  id: TEST_DOUBLE_PROVIDER_ID,
  name: 'BizDev test double (scripted)',
  envKeys: [TEST_DOUBLES_ENV],
  defaultModel: 'scripted',
  defaultModels: [{ id: 'scripted', name: 'Scripted', contextWindow: 128_000 }],
  isConfigured: (env) => testDoublesEnabled((env ?? process.env) as EnvLike),
  resolveApiKey: (env) => (testDoublesEnabled((env ?? process.env) as EnvLike) ? 'scripted' : null),
  getConfiguredEnvKey: () => TEST_DOUBLES_ENV,
  createModel: (options) => createScriptedLanguageModel(options.modelId || 'scripted'),
}

export function registerBizdevTestDoubles(env: EnvLike = process.env): boolean {
  if (!testDoublesEnabled(env)) return false
  llmProviderRegistry.register(scriptedLlmProvider)
  return true
}
