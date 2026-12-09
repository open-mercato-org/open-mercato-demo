import { createModuleEvents } from '@open-mercato/shared/modules/events'

const events = [
  {
    id: 'selena_demo.inbox.sent',
    label: 'Demo claim email sent',
    entity: 'inbox',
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
