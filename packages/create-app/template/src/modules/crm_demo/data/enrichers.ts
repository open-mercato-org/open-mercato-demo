import type { EntityManager } from '@mikro-orm/postgresql'
import type { EnricherContext, ResponseEnricher } from '@open-mercato/shared/lib/crud/response-enricher'
import { CrmDemoOrder } from './entities'
import { toSummary } from '../lib/orders'

type DealRecord = Record<string, unknown> & { id: string }

const dealOrderEnricher: ResponseEnricher<DealRecord> = {
  id: 'crm_demo.deal-order',
  targetEntity: 'customers.deal',
  priority: 5,
  timeout: 2000,
  critical: false,
  fallback: { _crmDemo: null },

  async enrichOne(record, context) {
    const enriched = await this.enrichMany!([record], context)
    return enriched[0]
  },

  async enrichMany(records, context: EnricherContext) {
    const ids = records.map((record) => record.id).filter((id): id is string => typeof id === 'string')
    if (!ids.length || !context.tenantId) return records.map((record) => ({ ...record, _crmDemo: null }))
    const em = (context.em as EntityManager).fork()
    const where: Record<string, unknown> = { dealId: { $in: ids }, tenantId: context.tenantId, deletedAt: null }
    if (context.organizationId) where.organizationId = context.organizationId
    const orders = await em.find(CrmDemoOrder, where)
    const byDeal = new Map(orders.map((order) => [order.dealId, order]))
    const now = Date.now()
    return records.map((record) => {
      const order = byDeal.get(record.id)
      return { ...record, _crmDemo: order ? toSummary(order, now) : null }
    })
  },
}

export const enrichers: ResponseEnricher[] = [dealOrderEnricher]

export default enrichers
