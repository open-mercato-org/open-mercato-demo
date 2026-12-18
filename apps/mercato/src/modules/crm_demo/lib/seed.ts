import type { AwilixContainer } from 'awilix'
import type { EntityManager } from '@mikro-orm/postgresql'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { CrmDemoOrder } from '../data/entities'
import { CUSTOMER_POOL, FIRST_ORDER_NUMBER, SEED_DEALS, contactEmailFor, type SeedDeal } from './constants'
import { seedInboundBody } from './inbound'
import { missingFields, missingRequestText, scriptedExtract, scriptedReply } from './agent'
import { createDeal, createQuote, deleteDeal, deleteQuote, ensureCustomer, ensurePipeline, markQuoteSent } from './crm'
import { calculateQuote } from './pricing/calculate'
import { getPricingRules, loadOrCreateSettings } from './settings'
import { ensureDemoWorkflows, removeWorkflowDraft } from './workflowsSeed'
import { withOrgLock } from './orders'
import type { CrmDemoScope } from './route'
import type { ExtractedRequest } from './types'

const logger = createLogger('crm_demo').child({ component: 'seed' })

function forkEm(container: AwilixContainer): EntityManager {
  return (container.resolve('em') as EntityManager).fork()
}

const MINUTES: Record<string, number> = { '8 min': 8, '12 min': 12, '24 min': 24, '36 min': 36, '1 hr': 60, '2 hr': 120 }

async function seedOrder(container: AwilixContainer, em: EntityManager, scope: CrmDemoScope, deal: SeedDeal, index: number): Promise<void> {
  const settings = await loadOrCreateSettings(em, scope)
  const { pipelineId, stageIds } = await ensurePipeline(container, em, scope, settings)
  const { companyId, personId } = await ensureCustomer(container, em, scope, settings, deal.company, deal.contact, deal.email)
  const body = seedInboundBody(deal)
  const extracted: ExtractedRequest = { ...scriptedExtract(body, deal.city), panel: deal.panel, site: deal.site, areaM2: deal.areaM2, pitchDeg: deal.pitchDeg, ridgeM: deal.ridgeM, city: deal.city }
  const missing = missingFields(extracted)
  const orderNumber = Number(deal.quoteNumber.replace('Q-', ''))
  const receivedAt = new Date(Date.now() - (MINUTES[deal.receivedLabel] ?? 30) * 60000)
  const dealId = await createDeal(container, scope, {
    title: `${deal.company} · ${deal.subject}`,
    pipelineId,
    stageId: stageIds[deal.stage],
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
    sequenceNo: index,
    kind: 'seed',
    seedKey: deal.key,
    companyName: deal.company,
    contactName: deal.contact,
    contactEmail: deal.email,
    project: deal.site,
    city: deal.city,
    subject: deal.subject,
    inboundBody: body,
    receivedLabel: deal.receivedLabel,
    extracted: extracted as unknown as Record<string, unknown>,
    missing,
    step: 'waiting',
    stepElapsedMs: 0,
    stepStartedAt: null,
    agentMode: 'scripted',
    activity: [
      { step: 'read', label: 'Email received', at: receivedAt.toISOString(), detail: deal.email },
      { step: 'extract', label: 'Details extracted', at: receivedAt.toISOString(), detail: null },
    ],
    createdAt: receivedAt,
    updatedAt: new Date(),
  })
  if (deal.stage === 'new') {
    order.missingRequest = missingRequestText(deal.contact, deal.subject, missing)
  } else {
    const calculation = calculateQuote(
      { panel: deal.panel, areaM2: deal.areaM2 ?? 0, pitchDeg: deal.pitchDeg ?? 0, ridgeM: deal.ridgeM, city: deal.city },
      getPricingRules(settings),
      settings.rulesVersion,
    )
    order.calculation = calculation as unknown as Record<string, unknown>
    order.rulesVersion = settings.rulesVersion
    order.quoteNumber = deal.quoteNumber
    order.quoteTotal = calculation.net.toFixed(2)
    order.quoteCreatedAt = receivedAt
    const reply = scriptedReply({
      contactName: deal.contact,
      quoteNumber: deal.quoteNumber,
      site: deal.site,
      city: deal.city,
      subject: deal.subject,
      extracted,
      calculation,
    })
    order.draftSubject = reply.subject
    order.draftBody = reply.body
    order.draftReadyAt = receivedAt
    order.step = 'draft'
    if (deal.stage === 'sent') {
      order.step = 'sent'
      order.sentSubject = reply.subject
      order.sentBody = reply.body
      order.sentAt = receivedAt
    }
  }
  em.persist(order)
  await em.flush()
  if (order.calculation) {
    const quoteId = await createQuote(container, em, scope, {
      quoteNumber: deal.quoteNumber,
      companyId,
      personId,
      companyName: deal.company,
      contactName: deal.contact,
      contactEmail: deal.email,
      calculation: order.calculation as never,
      orderId: order.id,
      dealId,
      subject: deal.subject,
    })
    order.quoteId = quoteId
    await em.flush()
    const { updateDeal } = await import('./crm')
    await updateDeal(container, scope, dealId, { valueAmount: Number(order.quoteTotal) })
    if (deal.stage === 'sent') await markQuoteSent(container, em, scope, quoteId)
  }
}

export async function seedCustomers(container: AwilixContainer, scope: CrmDemoScope): Promise<void> {
  const em = forkEm(container)
  const settings = await loadOrCreateSettings(em, scope)
  for (const entry of CUSTOMER_POOL) {
    await ensureCustomer(container, em, scope, settings, entry.company, entry.contact, contactEmailFor(entry.company, entry.contact))
  }
}

export async function seedDemo(container: AwilixContainer, scope: CrmDemoScope): Promise<{ created: boolean }> {
  return withOrgLock(scope, async () => {
    const em = forkEm(container)
    const settings = await loadOrCreateSettings(em, scope)
    await ensurePipeline(container, em, scope, settings)
    const existing = await em.count(CrmDemoOrder, { tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null })
    if (existing > 0) {
      await ensureDemoWorkflows(container, em, scope, settings)
      return { created: false }
    }
    let index = 1
    for (const deal of SEED_DEALS) {
      await seedOrder(container, em, scope, deal, index++)
    }
    await ensureDemoWorkflows(container, em, scope, settings)
    return { created: true }
  })
}

export async function resetDemo(container: AwilixContainer, scope: CrmDemoScope): Promise<void> {
  await withOrgLock(scope, async () => {
    const em = forkEm(container)
    const settings = await loadOrCreateSettings(em, scope)
    const orders = await em.find(CrmDemoOrder, { tenantId: scope.tenantId, organizationId: scope.organizationId })
    for (const order of orders) {
      if (order.quoteId) await deleteQuote(container, scope, order.quoteId, order.quoteNumber)
      if (order.dealId) await deleteDeal(container, scope, order.dealId)
    }
    await em.nativeDelete(CrmDemoOrder, { tenantId: scope.tenantId, organizationId: scope.organizationId })
    await removeWorkflowDraft(container, em, scope, settings).catch((err) => {
      logger.warn('Could not remove workflow draft', { err: err instanceof Error ? err.message : String(err) })
    })
    settings.nextOrderNumber = FIRST_ORDER_NUMBER
    settings.sequenceCounter = 0
    settings.paused = false
    settings.priorityView = false
    settings.workflowDraftId = null
    settings.highlightRule = null
    settings.integrations = null
    settings.permissions = null
    await em.flush()
    let index = 1
    for (const deal of SEED_DEALS) {
      await seedOrder(container, em, scope, deal, index++)
    }
  })
}
