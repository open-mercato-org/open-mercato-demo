import type { NotificationTypeDefinition } from '@open-mercato/shared/modules/notifications/types'

export const NORDIS_REPLY_RECORDED_NOTIFICATION = 'nordis_demo.customer_reply.recorded'
export const NORDIS_GOODWILL_GRANTED_NOTIFICATION = 'nordis_demo.goodwill.granted'
export const NORDIS_TASK_ASSIGNED_NOTIFICATION = 'nordis_demo.task.assigned'
export const NORDIS_LOT_ALERT_NOTIFICATION = 'nordis_demo.lot_alert.decided'

function claimNotification(type: string, key: string, icon: string): NotificationTypeDefinition {
  return {
    type,
    module: 'nordis_demo',
    channels: ['in_app'],
    titleKey: `nordis_demo.notifications.${key}.title`,
    bodyKey: `nordis_demo.notifications.${key}.body`,
    icon,
    severity: 'info',
    actions: [],
    linkHref: '/backend/nordis-demo/inbox',
    expiresAfterHours: 168,
  }
}

export const notificationTypes: NotificationTypeDefinition[] = [
  {
    type: NORDIS_REPLY_RECORDED_NOTIFICATION,
    module: 'nordis_demo',
    channels: ['in_app'],
    titleKey: 'nordis_demo.notifications.replyRecorded.title',
    bodyKey: 'nordis_demo.notifications.replyRecorded.body',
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
  claimNotification(NORDIS_GOODWILL_GRANTED_NOTIFICATION, 'goodwillGranted', 'badge-percent'),
  claimNotification(NORDIS_TASK_ASSIGNED_NOTIFICATION, 'taskAssigned', 'clipboard-check'),
  claimNotification(NORDIS_LOT_ALERT_NOTIFICATION, 'lotAlertDecided', 'shield-alert'),
]

export default notificationTypes
