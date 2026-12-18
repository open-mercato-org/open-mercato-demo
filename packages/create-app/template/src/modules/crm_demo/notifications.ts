import type { NotificationTypeDefinition } from '@open-mercato/shared/modules/notifications/types'

export const notificationTypes: NotificationTypeDefinition[] = [
  {
    type: 'crm_demo.quote.replied',
    channels: ['in_app'],
    module: 'crm_demo',
    titleKey: 'crm_demo.notifications.quoteReplied.title',
    bodyKey: 'crm_demo.notifications.quoteReplied.body',
    icon: 'message-square-reply',
    severity: 'info',
    actions: [
      {
        id: 'open',
        labelKey: 'crm_demo.notifications.quoteReplied.open',
        variant: 'outline',
        href: '/backend/crm-demo/deals?reply={sourceEntityId}',
        icon: 'external-link',
      },
    ],
    linkHref: '/backend/crm-demo/deals?reply={sourceEntityId}',
    expiresAfterHours: 168,
  },
]

export default notificationTypes
