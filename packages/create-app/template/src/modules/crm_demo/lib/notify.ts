import type { AwilixContainer } from 'awilix'
import { resolveNotificationService } from '@open-mercato/core/modules/notifications/lib/notificationService'
import { buildFeatureNotificationFromType } from '@open-mercato/core/modules/notifications/lib/notificationBuilder'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { notificationTypes } from '../notifications'
import type { CrmDemoOrder } from '../data/entities'
import type { CrmDemoScope } from './route'

const logger = createLogger('crm_demo').child({ component: 'notify' })

export async function notifyQuoteReply(container: AwilixContainer, scope: CrmDemoScope, order: CrmDemoOrder): Promise<void> {
  try {
    const typeDef = notificationTypes.find((type) => type.type === 'crm_demo.quote.replied')
    if (!typeDef) return
    const service = resolveNotificationService(container as unknown as Parameters<typeof resolveNotificationService>[0])
    const input = buildFeatureNotificationFromType(typeDef, {
      requiredFeature: 'crm_demo.view',
      bodyVariables: { company: order.companyName, quoteNumber: order.quoteNumber ?? '', contact: order.contactName },
      titleVariables: { company: order.companyName, quoteNumber: order.quoteNumber ?? '' },
      sourceEntityType: 'crm_demo:order',
      sourceEntityId: order.id,
      linkHref: `/backend/crm-demo/deals?reply=${order.id}`,
    })
    await service.createForFeature(input, { tenantId: scope.tenantId, organizationId: scope.organizationId })
  } catch (err) {
    logger.warn('Could not create the quote reply notification', { err: err instanceof Error ? err.message : String(err) })
  }
}
