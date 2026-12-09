import type { NotificationTypeDefinition } from '@open-mercato/shared/modules/notifications/types'

export const SELENA_REPLY_RECORDED_NOTIFICATION = 'selena_demo.customer_reply.recorded'

export const notificationTypes: NotificationTypeDefinition[] = [
  {
    type: SELENA_REPLY_RECORDED_NOTIFICATION,
    module: 'selena_demo',
    channels: ['in_app'],
    titleKey: 'selena_demo.notifications.replyRecorded.title',
    bodyKey: 'selena_demo.notifications.replyRecorded.body',
    icon: 'mail-check',
    severity: 'info',
    actions: [
      {
        id: 'view',
        labelKey: 'common.view',
        variant: 'outline',
        href: '/backend/warranty_claims/{sourceEntityId}',
        icon: 'external-link',
      },
    ],
    linkHref: '/backend/warranty_claims/{sourceEntityId}',
    expiresAfterHours: 168,
  },
]

export default notificationTypes
