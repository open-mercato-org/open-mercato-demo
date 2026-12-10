import { createModuleEvents } from '@open-mercato/shared/modules/events'

const events = [
  {
    id: 'selena_demo.inbox.sent',
    label: 'Demo claim email sent',
    entity: 'inbox',
    category: 'lifecycle',
    clientBroadcast: true,
  },
  {
    id: 'selena_demo.lot_cluster.detected',
    label: 'Lot claim cluster detected',
    entity: 'lot_alert',
    category: 'lifecycle',
    clientBroadcast: true,
  },
  {
    id: 'selena_demo.lot_alert.updated',
    label: 'Lot quality alert updated',
    entity: 'lot_alert',
    category: 'lifecycle',
    clientBroadcast: true,
  },
] as const

export const eventsConfig = createModuleEvents({
  moduleId: 'selena_demo',
  events,
})

export const emitSelenaDemoEvent = eventsConfig.emit

export type SelenaDemoEventId = typeof events[number]['id']

export default eventsConfig
