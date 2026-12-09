import type { ModuleInjectionTable } from '@open-mercato/shared/modules/widgets/injection'

const historyTab = {
  widgetId: 'bizdev_agents.injection.pipeline-history-tab',
  kind: 'tab' as const,
  groupLabel: 'bizdev_agents.tab.title',
  priority: 30,
}

export const injectionTable: ModuleInjectionTable = {
  'bizdev_playbooks.strategy.detail:actions': {
    widgetId: 'bizdev_agents.injection.find-companies-button',
    priority: 50,
  },
  'bizdev_playbooks.strategy.detail:activity': {
    widgetId: 'bizdev_agents.injection.strategy-agent-activity',
    priority: 50,
  },
  'prospects.company.detail:activity': {
    widgetId: 'bizdev_agents.injection.company-agent-activity',
    priority: 50,
  },
  'detail:customers.person:tabs': [historyTab],
  'customers.person.detail:tabs': [historyTab],
  'detail:customers.company:tabs': [historyTab],
  'customers.company.detail:tabs': [historyTab],
  'data-table:prospects.work-list:columns': {
    widgetId: 'bizdev_agents.injection.work-list-chips',
    priority: 30,
  },
}

export default injectionTable
