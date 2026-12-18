import type { AwilixContainer } from 'awilix'
import type { EntityManager } from '@mikro-orm/postgresql'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { CrmDemoOrder, CrmDemoSettings } from '../data/entities'
import {
  CUSTOMER_POOL,
  FIRST_ORDER_NUMBER,
  ORDER_STEPS,
  PROCESSING_STEPS,
  TOTAL_PROCESSING_MS,
  contactEmailFor,
  stageForStep,
  stepIndex,
  stepLabel,
  type StageKey,
} from './constants'
import { generatedInboundBody, excerptOf, customerReplyBody } from './inbound'
import { isLlmConfigured, missingFields, missingRequestText, runExtraction, runReplyWriter, type RequiredField } from './agent'
import { createDeal, createQuote, ensureCustomer, ensurePipeline, markQuoteSent, updateDeal } from './crm'
import { calculateQuote } from './pricing/calculate'
import { getPricingRules, loadOrCreateSettings } from './settings'
import type { CrmDemoScope } from './route'
import type { ActivityEntry, AgentMode, DemoState, ExtractedRequest, OrderCalculation, OrderDetail, OrderSummary } from './types'

const logger = createLogger('crm_demo').child({ component: 'orders' })

const locks = new Map<string, Promise<unknown>>()

export async function withOrgLock<T>(scope: CrmDemoScope, work: () => Promise<T>): Promise<T> {
  const key = `${scope.tenantId}:${scope.organizationId}`
  const previous = locks.get(key) ?? Promise.resolve()
  const next = previous.catch(() => undefined).then(work)
  locks.set(key, next)
  try {
    return await next
  } finally {
    if (locks.get(key) === next) locks.delete(key)
  }
}

function iso(value: Date | null | undefined): string | null {
  return value ? new Date(value).toISOString() : null
}

function numberOrNull(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function stepDuration(step: string): number {
  return ORDER_STEPS.find((entry) => entry.key === step)?.durationMs ?? 0
}

export function isProcessing(order: CrmDemoOrder): boolean {
  return PROCESSING_STEPS.includes(order.step as (typeof PROCESSING_STEPS)[number])
}

function elapsedInStep(order: CrmDemoOrder, now: number): number {
  const running = order.stepStartedAt ? now - new Date(order.stepStartedAt).getTime() : 0
  return Math.max(0, order.stepElapsedMs + running)
}

function progressOf(order: CrmDemoOrder, now: number): number {
  if (order.step === 'draft' || order.step === 'sent') return 1
  if (!isProcessing(order)) return 0
  let done = 0
  for (const step of PROCESSING_STEPS) {
    if (step === order.step) break
    done += stepDuration(step)
  }
  const current = Math.min(elapsedInStep(order, now), stepDuration(order.step))
  return Math.min(0.99, (done + current) / TOTAL_PROCESSING_MS)
}

export function toSummary(order: CrmDemoOrder, now = Date.now()): OrderSummary {
  return {
    id: order.id,
    dealId: order.dealId ?? null,
    quoteId: order.quoteId ?? null,
    orderNumber: order.orderNumber,
    kind: order.kind === 'seed' ? 'seed' : 'generated',
    sequenceNo: order.sequenceNo,
    stage: stageForStep(order.step),
    step: order.step,
    stepLabel: order.step === 'waiting' ? waitingLabel(order.missing ?? []) : stepLabel(order.step),
    progress: progressOf(order, now),
    companyName: order.companyName,
    contactName: order.contactName,
    contactEmail: order.contactEmail,
    project: order.project,
    city: order.city,
    subject: order.subject,
    excerpt: excerptOf(order.inboundBody),
    receivedLabel: order.receivedLabel ?? null,
    missing: order.missing ?? [],
    quoteNumber: order.quoteNumber ?? null,
    quoteTotal: numberOrNull(order.quoteTotal),
    agentMode: order.agentMode === 'llm' ? 'llm' : 'scripted',
    agentNote: order.agentNote ?? null,
    draftReadyAt: iso(order.draftReadyAt),
    sentAt: iso(order.sentAt),
    replyReceivedAt: iso(order.replyReceivedAt),
    replyReviewedAt: iso(order.replyReviewedAt),
    hasUnreadReply: Boolean(order.replyReceivedAt && !order.replyReviewedAt),
    createdAt: iso(order.createdAt) ?? new Date().toISOString(),
    updatedAt: iso(order.updatedAt) ?? new Date().toISOString(),
  }
}

function waitingLabel(missing: string[]): string {
  if (missing.includes('pitchDeg')) return 'Waiting for pitch'
  if (missing.includes('areaM2')) return 'Waiting for dimensions'
  return 'Waiting for details'
}

export function toDetail(order: CrmDemoOrder): OrderDetail {
  return {
    ...toSummary(order),
    inboundBody: order.inboundBody,
    extracted: (order.extracted as ExtractedRequest | null) ?? null,
    missingRequest: order.missingRequest ?? null,
    activity: (order.activity as ActivityEntry[] | null) ?? [],
    calculation: (order.calculation as OrderCalculation | null) ?? null,
    rulesVersion: order.rulesVersion ?? null,
    draftSubject: order.draftSubject ?? null,
    draftBody: order.draftBody ?? null,
    sentSubject: order.sentSubject ?? null,
    sentBody: order.sentBody ?? null,
    replyBody: order.replyBody ?? null,
    quoteCreatedAt: iso(order.quoteCreatedAt),
  }
}

export async function listOrders(em: EntityManager, scope: CrmDemoScope): Promise<CrmDemoOrder[]> {
  return em.find(
    CrmDemoOrder,
    { tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null },
    { orderBy: { sequenceNo: 'asc', orderNumber: 'asc' } },
  )
}

export async function findOrder(em: EntityManager, scope: CrmDemoScope, id: string): Promise<CrmDemoOrder | null> {
  return em.findOne(CrmDemoOrder, { id, tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null })
}

export async function loadState(em: EntityManager, scope: CrmDemoScope): Promise<DemoState> {
  const settings = await loadOrCreateSettings(em, scope)
  const orders = await listOrders(em, scope)
  const now = Date.now()
  const generated = orders.filter((order) => order.kind !== 'seed')
  return {
    paused: settings.paused,
    agentMode: settings.agentMode === 'llm' ? 'llm' : 'scripted',
    pipelineId: settings.pipelineId ?? null,
    stageIds: (settings.stageIds ?? {}) as Partial<Record<StageKey, string>>,
    rulesVersion: settings.rulesVersion,
    priorityView: settings.priorityView,
    workflowDraftId: settings.workflowDraftId ?? null,
    llmAvailable: isLlmConfigured(),
    counters: {
      quotesCreated: generated.filter((order) => order.quoteNumber).length,
      processing: generated.filter((order) => isProcessing(order)).length,
      draftsReady: generated.filter((order) => order.step === 'draft').length,
      sent: generated.filter((order) => order.step === 'sent').length,
    },
    orders: orders.map((order) => toSummary(order, now)),
    serverTime: new Date(now).toISOString(),
  }
}

function pushActivity(order: CrmDemoOrder, step: string, label: string, detail?: string | null) {
  const entries = Array.isArray(order.activity) ? [...order.activity] : []
  entries.push({ step, label, at: new Date().toISOString(), detail: detail ?? null })
  order.activity = entries
}

export async function createGeneratedOrder(container: AwilixContainer, em: EntityManager, scope: CrmDemoScope): Promise<CrmDemoOrder> {
  const settings = await loadOrCreateSettings(em, scope)
  const { pipelineId, stageIds } = await ensurePipeline(container, em, scope, settings)
  const orderNumber = Math.max(settings.nextOrderNumber, FIRST_ORDER_NUMBER)
  const entry = CUSTOMER_POOL[(orderNumber - FIRST_ORDER_NUMBER) % CUSTOMER_POOL.length]
  settings.nextOrderNumber = orderNumber + 1
  settings.sequenceCounter = settings.sequenceCounter + 1
  const sequenceNo = settings.sequenceCounter + 100
  await em.flush()
  const email = contactEmailFor(entry.company, entry.contact)
  const { companyId, personId } = await ensureCustomer(container, em, scope, settings, entry.company, entry.contact, email)
  const dealId = await createDeal(container, scope, {
    title: `${entry.company} #${orderNumber}`,
    pipelineId,
    stageId: stageIds.new,
    companyId,
    personId,
  })
  const order = em.create(CrmDemoOrder, {
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    dealId,
    companyId,
    personId,
    orderNumber,
    sequenceNo,
    kind: 'generated',
    companyName: entry.company,
    contactName: entry.contact,
    contactEmail: email,
    project: entry.project,
    city: 'Utrecht',
    subject: `Roof panels for ${entry.project}`,
    inboundBody: generatedInboundBody(entry.contact, entry.project),
    receivedLabel: null,
    step: 'read',
    stepElapsedMs: 0,
    stepStartedAt: settings.paused ? null : new Date(),
    agentMode: settings.agentMode === 'llm' ? 'llm' : 'scripted',
    activity: [{ step: 'read', label: 'Email received', at: new Date().toISOString(), detail: email }],
    createdAt: new Date(),
    updatedAt: new Date(),
  })
  em.persist(order)
  await em.flush()
  return order
}

type StepContext = {
  container: AwilixContainer
  em: EntityManager
  scope: CrmDemoScope
  settings: CrmDemoSettings
}

function forkEm(container: AwilixContainer): EntityManager {
  return (container.resolve('em') as EntityManager).fork()
}

function startBackground(ctx: StepContext, orderId: string, kind: 'extract' | 'write', work: (em: EntityManager, order: CrmDemoOrder) => Promise<void>) {
  const run = async () => {
    const em = forkEm(ctx.container)
    try {
      const order = await findOrder(em, ctx.scope, orderId)
      if (!order) return
      await work(em, order)
      order.agentPending = null
      await em.flush()
    } catch (err) {
      logger.warn('Background agent work failed', { orderId, kind, err: err instanceof Error ? err.message : String(err) })
      const order = await findOrder(em, ctx.scope, orderId).catch(() => null)
      if (order) {
        order.agentPending = null
        await em.flush().catch(() => undefined)
      }
    }
  }
  void run()
}

async function applyExtraction(order: CrmDemoOrder, extracted: ExtractedRequest, note: string | null) {
  order.extracted = extracted as unknown as Record<string, unknown>
  if (note) order.agentNote = note
  const fields = [
    extracted.areaM2 !== null ? `${extracted.areaM2} m²` : null,
    extracted.pitchDeg !== null ? `${extracted.pitchDeg}°` : null,
    extracted.ridgeM !== null ? `${extracted.ridgeM} m ridge` : null,
    extracted.city,
  ].filter(Boolean)
  pushActivity(order, 'extract', 'Details extracted', fields.join(' · '))
}

async function applyReply(order: CrmDemoOrder, reply: { subject: string; body: string; note: string | null }) {
  order.draftSubject = reply.subject
  order.draftBody = reply.body
  if (reply.note) order.agentNote = reply.note
  pushActivity(order, 'write', 'Reply drafted', order.agentMode === 'llm' && !reply.note ? 'Written by the LLM' : 'Written by the scripted agent')
}

async function enterStep(ctx: StepContext, order: CrmDemoOrder, next: string): Promise<void> {
  order.step = next
  order.stepElapsedMs = 0
  order.stepStartedAt = ctx.settings.paused ? null : new Date()
  const mode: AgentMode = order.agentMode === 'llm' ? 'llm' : 'scripted'
  if (next === 'extract') {
    if (mode === 'llm') {
      order.agentPending = 'extract'
      await ctx.em.flush()
      const body = order.inboundBody
      const city = order.city
      startBackground(ctx, order.id, 'extract', async (_em, fresh) => {
        const { extracted, note } = await runExtraction('llm', body, city)
        await applyExtraction(fresh, extracted, note)
      })
    } else {
      const { extracted, note } = await runExtraction('scripted', order.inboundBody, order.city)
      await applyExtraction(order, extracted, note)
    }
    return
  }
  if (next === 'verify') {
    const extracted = (order.extracted as ExtractedRequest | null) ?? null
    const missing: RequiredField[] = extracted ? missingFields(extracted) : ['areaM2', 'pitchDeg']
    order.missing = missing
    if (missing.length > 0) {
      order.missingRequest = missingRequestText(order.contactName, order.subject, missing)
      order.step = 'waiting'
      order.stepStartedAt = null
      pushActivity(order, 'verify', 'Details missing', missing.join(', '))
    } else {
      pushActivity(order, 'verify', 'All details present', null)
    }
    return
  }
  if (next === 'price') {
    const extracted = order.extracted as ExtractedRequest
    const rules = getPricingRules(ctx.settings)
    const calculation = calculateQuote(
      { panel: extracted.panel ?? 0, areaM2: extracted.areaM2 ?? 0, pitchDeg: extracted.pitchDeg ?? 0, ridgeM: extracted.ridgeM ?? 0, city: extracted.city ?? order.city },
      rules,
      ctx.settings.rulesVersion,
    )
    order.calculation = calculation as unknown as Record<string, unknown>
    order.rulesVersion = ctx.settings.rulesVersion
    pushActivity(order, 'price', 'Price calculated', `${calculation.net.toFixed(2)} ${calculation.currency} · rules v${ctx.settings.rulesVersion}`)
    return
  }
  if (next === 'prepare') {
    pushActivity(order, 'prepare', 'Quote lines prepared', null)
    return
  }
  if (next === 'write') {
    const calculation = order.calculation as unknown as OrderCalculation
    const quoteNumber = `Q-${order.orderNumber}`
    const quoteId = await createQuote(ctx.container, ctx.em, ctx.scope, {
      quoteNumber,
      companyId: order.companyId ?? null,
      personId: order.personId ?? null,
      companyName: order.companyName,
      contactName: order.contactName,
      contactEmail: order.contactEmail,
      calculation,
      orderId: order.id,
      dealId: order.dealId ?? null,
      subject: order.subject,
    })
    order.quoteId = quoteId
    order.quoteNumber = quoteNumber
    order.quoteTotal = calculation.net.toFixed(2)
    order.quoteCreatedAt = new Date()
    pushActivity(order, 'write', 'Quote created', quoteNumber)
    if (order.dealId) await updateDeal(ctx.container, ctx.scope, order.dealId, { valueAmount: calculation.net })
    const extracted = order.extracted as ExtractedRequest
    const replyInput = {
      contactName: order.contactName,
      quoteNumber,
      site: extracted.site ?? order.project,
      city: extracted.city ?? order.city,
      subject: order.subject,
      extracted,
      calculation,
      inboundBody: order.inboundBody,
    }
    if (mode === 'llm') {
      order.agentPending = 'write'
      await ctx.em.flush()
      startBackground(ctx, order.id, 'write', async (_em, fresh) => {
        await applyReply(fresh, await runReplyWriter('llm', replyInput))
      })
    } else {
      await applyReply(order, await runReplyWriter('scripted', replyInput))
    }
    return
  }
  if (next === 'attach') {
    pushActivity(order, 'attach', 'PDF attached', `${order.quoteNumber}.pdf`)
    return
  }
  if (next === 'draft') {
    order.stepStartedAt = null
    order.draftReadyAt = new Date()
    pushActivity(order, 'draft', 'Draft ready for review', null)
    const stageIds = ctx.settings.stageIds ?? {}
    if (order.dealId && stageIds.drafts) await updateDeal(ctx.container, ctx.scope, order.dealId, { stageId: stageIds.drafts })
  }
}

function nextStepOf(step: string): string | null {
  const index = stepIndex(step)
  if (index < 0) return null
  return ORDER_STEPS[index + 1]?.key ?? null
}

async function advanceOrder(ctx: StepContext, order: CrmDemoOrder, carryMs: number): Promise<void> {
  const next = nextStepOf(order.step)
  if (!next || next === 'sent') return
  await enterStep(ctx, order, next)
  if (isProcessing(order) && order.stepStartedAt && carryMs > 0) {
    order.stepStartedAt = new Date(Date.now() - Math.min(carryMs, stepDuration(order.step)))
  }
}

export async function tick(container: AwilixContainer, scope: CrmDemoScope): Promise<void> {
  await withOrgLock(scope, async () => {
    const em = forkEm(container)
    const settings = await loadOrCreateSettings(em, scope)
    if (settings.paused) return
    const ctx: StepContext = { container, em, scope, settings }
    const orders = (await listOrders(em, scope)).filter((order) => isProcessing(order))
    for (const order of orders) {
      let guard = 0
      while (isProcessing(order) && !order.agentPending && guard < ORDER_STEPS.length) {
        guard += 1
        const now = Date.now()
        if (!order.stepStartedAt) order.stepStartedAt = new Date(now)
        const elapsed = elapsedInStep(order, now)
        const duration = stepDuration(order.step)
        if (elapsed < duration) break
        try {
          await advanceOrder(ctx, order, elapsed - duration)
        } catch (err) {
          logger.error('Order step failed', { orderId: order.id, step: order.step, err: err instanceof Error ? err.message : String(err) })
          order.agentNote = 'A step failed – see server log'
          break
        }
      }
      await em.flush()
    }
  })
}

export async function stepAll(container: AwilixContainer, scope: CrmDemoScope): Promise<void> {
  await withOrgLock(scope, async () => {
    const em = forkEm(container)
    const settings = await loadOrCreateSettings(em, scope)
    settings.paused = true
    const ctx: StepContext = { container, em, scope, settings }
    const orders = (await listOrders(em, scope)).filter((order) => isProcessing(order) && !order.agentPending)
    for (const order of orders) {
      await advanceOrder(ctx, order, 0)
      order.stepStartedAt = null
      order.stepElapsedMs = 0
    }
    await em.flush()
  })
}

export async function setPaused(container: AwilixContainer, scope: CrmDemoScope, paused: boolean): Promise<void> {
  await withOrgLock(scope, async () => {
    const em = forkEm(container)
    const settings = await loadOrCreateSettings(em, scope)
    const now = Date.now()
    const orders = (await listOrders(em, scope)).filter((order) => isProcessing(order))
    for (const order of orders) {
      if (paused) {
        order.stepElapsedMs = elapsedInStep(order, now)
        order.stepStartedAt = null
      } else if (!order.stepStartedAt) {
        order.stepStartedAt = new Date(now)
      }
    }
    settings.paused = paused
    await em.flush()
  })
}

export async function saveDraft(em: EntityManager, order: CrmDemoOrder, input: { subject: string; body: string }): Promise<void> {
  order.draftSubject = input.subject
  order.draftBody = input.body
  await em.flush()
}

export async function sendDraft(
  container: AwilixContainer,
  scope: CrmDemoScope,
  orderId: string,
  input: { subject: string; body: string },
): Promise<CrmDemoOrder | null> {
  return withOrgLock(scope, async () => {
    const em = forkEm(container)
    const order = await findOrder(em, scope, orderId)
    if (!order || order.step !== 'draft') return order
    const settings = await loadOrCreateSettings(em, scope)
    order.sentSubject = input.subject
    order.sentBody = input.body
    order.draftSubject = input.subject
    order.draftBody = input.body
    order.sentAt = new Date()
    order.step = 'sent'
    settings.sequenceCounter = settings.sequenceCounter + 1
    order.sequenceNo = settings.sequenceCounter + 100
    pushActivity(order, 'sent', 'Quote email sent', order.contactEmail)
    await em.flush()
    const stageIds = settings.stageIds ?? {}
    if (order.dealId && stageIds.sent) await updateDeal(container, scope, order.dealId, { stageId: stageIds.sent })
    if (order.quoteId) await markQuoteSent(container, em, scope, order.quoteId)
    return order
  })
}

export async function simulateReply(em: EntityManager, order: CrmDemoOrder): Promise<CrmDemoOrder> {
  order.replyBody = customerReplyBody(order.contactName, order.quoteNumber ?? '')
  order.replyReceivedAt = new Date()
  order.replyReviewedAt = null
  pushActivity(order, 'reply', 'Customer replied', order.contactEmail)
  await em.flush()
  return order
}

export async function markReviewed(em: EntityManager, order: CrmDemoOrder): Promise<CrmDemoOrder> {
  order.replyReviewedAt = new Date()
  await em.flush()
  return order
}

export async function setAgentMode(em: EntityManager, scope: CrmDemoScope, mode: AgentMode): Promise<void> {
  const settings = await loadOrCreateSettings(em, scope)
  settings.agentMode = mode
  await em.flush()
}

export function priorityOrders(orders: CrmDemoOrder[], threshold: number): Array<{ order: CrmDemoOrder; reason: 'reply' | 'incomplete' | 'draft' }> {
  const replies = orders.filter((order) => order.replyReceivedAt && !order.replyReviewedAt).map((order) => ({ order, reason: 'reply' as const }))
  const incomplete = orders.filter((order) => order.step === 'waiting').map((order) => ({ order, reason: 'incomplete' as const }))
  const drafts = orders
    .filter((order) => order.step === 'draft' && (numberOrNull(order.quoteTotal) ?? 0) >= threshold)
    .sort((a, b) => (numberOrNull(b.quoteTotal) ?? 0) - (numberOrNull(a.quoteTotal) ?? 0))
    .map((order) => ({ order, reason: 'draft' as const }))
  return [...replies, ...incomplete, ...drafts]
}
