import type { NotificationTypeDefinition } from '@open-mercato/shared/modules/notifications/types'
import { NOTIFICATION_FOLLOW_UP_DUE, NOTIFICATION_ON_HOLD } from './data/constants'

const OUTREACH_HREF = '/backend/outreach/prospects/{sourceEntityId}'

export const notificationTypes: NotificationTypeDefinition[] = [
  {
    type: NOTIFICATION_FOLLOW_UP_DUE,
    module: 'outreach',
    channels: ['in_app'],
    titleKey: 'outreach.notifications.followUpDue.title',
    bodyKey: 'outreach.notifications.followUpDue.body',
    icon: 'alarm-clock',
    severity: 'warning',
    actions: [
      {
        id: 'open',
        labelKey: 'outreach.notifications.actions.open',
        variant: 'outline',
        href: OUTREACH_HREF,
        icon: 'external-link',
      },
    ],
    primaryActionId: 'open',
    linkHref: OUTREACH_HREF,
    expiresAfterHours: 336,
  },
  {
    type: NOTIFICATION_ON_HOLD,
    module: 'outreach',
    channels: ['in_app'],
    titleKey: 'outreach.notifications.onHold.title',
    bodyKey: 'outreach.notifications.onHold.body',
    icon: 'pause-circle',
    severity: 'warning',
    actions: [
      {
        id: 'open',
        labelKey: 'outreach.notifications.actions.open',
        variant: 'outline',
        href: OUTREACH_HREF,
        icon: 'external-link',
      },
    ],
    primaryActionId: 'open',
    linkHref: OUTREACH_HREF,
    expiresAfterHours: 720,
  },
]

export default notificationTypes
