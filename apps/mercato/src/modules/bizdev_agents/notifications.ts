import type { NotificationTypeDefinition } from '@open-mercato/shared/modules/notifications/types'
import { NOTIFICATION_DRAFT_READY } from './data/constants'

const DRAFT_HREF = '/backend/outreach/prospects/{sourceEntityId}'

export const notificationTypes: NotificationTypeDefinition[] = [
  {
    type: NOTIFICATION_DRAFT_READY,
    module: 'bizdev_agents',
    channels: ['in_app'],
    titleKey: 'bizdev_agents.notifications.draftReady.title',
    bodyKey: 'bizdev_agents.notifications.draftReady.body',
    icon: 'pen-line',
    severity: 'info',
    actions: [
      {
        id: 'open',
        labelKey: 'bizdev_agents.notifications.actions.review',
        variant: 'outline',
        href: DRAFT_HREF,
        icon: 'external-link',
      },
    ],
    primaryActionId: 'open',
    linkHref: DRAFT_HREF,
    expiresAfterHours: 336,
  },
]

export default notificationTypes
