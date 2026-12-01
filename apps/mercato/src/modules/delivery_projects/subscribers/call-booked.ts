import type { EntityManager } from '@mikro-orm/postgresql'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { loadCustomerEntities } from '../lib/customersBridge'
import { callBookedPayloadSchema, type LeadFromCallInput } from '../data/validators'
import type { LeadConversionResult } from '../lib/leadConversion'
import { buildSystemCommandContext, executeCommand } from '../lib/runtime'
import { parseScopedPayload, resolveSubscriberContainer, type SubscriberContext } from '../lib/subscriberPayload'

const logger = createLogger('delivery_projects').child({ subscriber: 'call-booked' })

export const metadata = {
  event: 'outreach.call.booked',
  persistent: true,
  id: 'delivery_projects:call-booked',
}

export default async function handle(payload: unknown, ctx: SubscriberContext): Promise<void> {
  const parsed = parseScopedPayload(callBookedPayloadSchema, payload, ctx)
  if (!parsed.ok) {
    logger.warn('Ignoring outreach.call.booked with an unusable payload', { reason: parsed.reason, issues: parsed.issues })
    return
  }
  const event = parsed.value
  const scope = { tenantId: event.tenantId, organizationId: event.organizationId }
  const container = resolveSubscriberContainer(ctx)
  const em = (container.resolve('em') as EntityManager).fork()
  const entities = await loadCustomerEntities(em, scope, event.companyId ? [event.personId, event.companyId] : [event.personId])
  if (!entities.has(event.personId)) {
    logger.info('Skipping booked call: the CRM person no longer exists', { prospectId: event.prospectId, personId: event.personId })
    return
  }
  const commandCtx = buildSystemCommandContext(container, scope)
  const input: LeadFromCallInput = {
    prospectId: event.prospectId,
    personId: event.personId,
    companyId: event.companyId && entities.has(event.companyId) ? event.companyId : null,
    ownerUserId: event.ownerUserId ?? null,
    touchId: event.touchId ?? null,
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
  }
  const result = await executeCommand<LeadFromCallInput, LeadConversionResult>(commandCtx, 'delivery_projects.lead.create_from_call', input)
  logger.info('Booked call converted to lead', { outcome: result.outcome, dealId: result.dealId, prospectId: event.prospectId })
}
