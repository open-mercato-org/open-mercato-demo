import type { NotificationTypeDefinition } from '@open-mercato/shared/modules/notifications/types'

export const SELENA_REPLY_RECORDED_NOTIFICATION = 'selena_demo.customer_reply.recorded'
export const SELENA_GOODWILL_GRANTED_NOTIFICATION = 'selena_demo.goodwill.granted'
export const SELENA_TASK_ASSIGNED_NOTIFICATION = 'selena_demo.task.assigned'
export const SELENA_LOT_ALERT_NOTIFICATION = 'selena_demo.lot_alert.decided'

function claimNotification(type: string, key: string, icon: string): NotificationTypeDefinition {
  return {
    type,
    module: 'selena_demo',
    channels: ['in_app'],
    titleKey: `selena_demo.notifications.${key}.title`,
    bodyKey: `selena_demo.notifications.${key}.body`,
    icon,
    severity: 'info',
    actions: [],
    linkHref: '/backend/selena-demo/inbox',
    expiresAfterHours: 168,
  }
}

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
  claimNotification(SELENA_GOODWILL_GRANTED_NOTIFICATION, 'goodwillGranted', 'badge-percent'),
  claimNotification(SELENA_TASK_ASSIGNED_NOTIFICATION, 'taskAssigned', 'clipboard-check'),
  claimNotification(SELENA_LOT_ALERT_NOTIFICATION, 'lotAlertDecided', 'shield-alert'),
]

export default notificationTypes
