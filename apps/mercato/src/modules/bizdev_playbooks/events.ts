import { createModuleEvents } from '@open-mercato/shared/modules/events'

const events = [
  { id: 'bizdev_playbooks.strategy.created', label: 'Strategy Created', entity: 'strategy', category: 'crud' },
  { id: 'bizdev_playbooks.strategy.updated', label: 'Strategy Updated', entity: 'strategy', category: 'crud' },
  { id: 'bizdev_playbooks.strategy.deleted', label: 'Strategy Deleted', entity: 'strategy', category: 'crud' },
  { id: 'bizdev_playbooks.strategy_version.created', label: 'Strategy Version Created', entity: 'strategy_version', category: 'crud' },
  { id: 'bizdev_playbooks.strategy_version.updated', label: 'Strategy Version Updated', entity: 'strategy_version', category: 'crud' },
  { id: 'bizdev_playbooks.strategy_version.deleted', label: 'Strategy Version Deleted', entity: 'strategy_version', category: 'crud' },
  {
    id: 'bizdev_playbooks.strategy_version.published',
    label: 'Strategy Version Published',
    entity: 'strategy_version',
    category: 'lifecycle',
    clientBroadcast: true,
  },
  { id: 'bizdev_playbooks.hook.created', label: 'Hook Created', entity: 'hook', category: 'crud' },
  { id: 'bizdev_playbooks.hook.updated', label: 'Hook Updated', entity: 'hook', category: 'crud', clientBroadcast: true },
  { id: 'bizdev_playbooks.hook.deleted', label: 'Hook Deleted', entity: 'hook', category: 'crud' },
] as const

export const eventsConfig = createModuleEvents({
  moduleId: 'bizdev_playbooks',
  events,
})

export const emitBizdevPlaybooksEvent = eventsConfig.emit

export type BizdevPlaybooksEventId = typeof events[number]['id']

export default eventsConfig
