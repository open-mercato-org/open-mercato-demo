import { buildNotificationFromType } from '@open-mercato/core/modules/notifications/lib/notificationBuilder'
import { resolveNotificationService } from '@open-mercato/core/modules/notifications/lib/notificationService'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { NOTIFICATION_DRAFT_READY } from '../data/constants'
import { notificationTypes } from '../notifications'
import type { BizdevScope, Resolver } from './peers'

const logger = createLogger('bizdev_agents').child({ component: 'notify' })

export async function notifyDraftReady(
  container: Resolver,
  scope: BizdevScope,
  params: { prospectId: string; draftId: string; recipients: Array<string | null | undefined>; personName: string | null; hookTitle: string | null },
): Promise<number> {
  const typeDef = notificationTypes.find((entry) => entry.type === NOTIFICATION_DRAFT_READY)
  const recipients = Array.from(new Set(params.recipients.filter((value): value is string => typeof value === 'string' && value.length > 0)))
  if (!typeDef || recipients.length === 0) return 0
  try {
    const service = resolveNotificationService(container)
    const variables = { person: params.personName ?? '', hook: params.hookTitle ?? '' }
    for (const recipientUserId of recipients) {
      await service.create(
        buildNotificationFromType(typeDef, {
          recipientUserId,
          titleVariables: variables,
          bodyVariables: variables,
          sourceEntityType: 'prospects:prospect',
          sourceEntityId: params.prospectId,
          linkHref: `/backend/outreach/prospects/${params.prospectId}`,
          groupKey: `${NOTIFICATION_DRAFT_READY}:${params.draftId}`,
        }),
        { tenantId: scope.tenantId, organizationId: scope.organizationId },
      )
    }
    return recipients.length
  } catch (err) {
    logger.warn('Could not send the draft-ready notification', { prospectId: params.prospectId, error: err instanceof Error ? err.message : String(err) })
    return 0
  }
}
