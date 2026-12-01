import { createModuleEvents } from '@open-mercato/shared/modules/events'

const events = [
  { id: 'bizdev_agents.pipeline.started', label: 'BizDev Pipeline Process Started', entity: 'pipeline', category: 'lifecycle' },
  {
    id: 'bizdev_agents.pipeline.updated',
    label: 'BizDev Pipeline Updated',
    entity: 'pipeline',
    category: 'lifecycle',
    clientBroadcast: true,
    excludeFromTriggers: true,
  },
  { id: 'bizdev_agents.draft.ready', label: 'BizDev Agent Draft Ready', entity: 'pipeline', category: 'lifecycle' },
] as const

export const eventsConfig = createModuleEvents({ moduleId: 'bizdev_agents', events })

export const emitBizdevAgentsEvent = eventsConfig.emit

export type BizdevAgentsEventId = (typeof events)[number]['id']

export default eventsConfig
