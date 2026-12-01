'use client'

import type { NotificationTypeDefinition } from '@open-mercato/shared/modules/notifications/types'
import { notificationTypes as serverNotificationTypes } from './notifications'
import { OutreachNotificationRenderer } from './widgets/notifications/OutreachNotificationRenderer'

export const outreachNotificationTypes: NotificationTypeDefinition[] = serverNotificationTypes.map((typeDef) => ({
  ...typeDef,
  Renderer: OutreachNotificationRenderer,
}))

export default outreachNotificationTypes
