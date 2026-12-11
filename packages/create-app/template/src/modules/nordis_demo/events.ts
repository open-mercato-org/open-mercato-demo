import { createModuleEvents } from '@open-mercato/shared/modules/events'

const events = [
  {
    id: 'nordis_demo.inbox.sent',
    label: 'Demo claim email sent',
    entity: 'inbox',
    category: 'lifecycle',
    clientBroadcast: true,
  },
  {
    id: 'nordis_demo.lot_cluster.detected',
    label: 'Lot claim cluster detected',
    entity: 'lot_alert',
    category: 'lifecycle',
    clientBroadcast: true,
  },
  {
    id: 'nordis_demo.lot_alert.updated',
    label: 'Lot quality alert updated',
    entity: 'lot_alert',
    category: 'lifecycle',
    clientBroadcast: true,
  },
] as const

export const eventsConfig = createModuleEvents({
  moduleId: 'nordis_demo',
  events,
})

export const emitNordisDemoEvent = eventsConfig.emit

export type NordisDemoEventId = typeof events[number]['id']

export default eventsConfig
