import type { ModuleInjectionTable } from '@open-mercato/shared/modules/widgets/injection'

const personTab = {
  widgetId: 'outreach.injection.person-outreach-tab',
  kind: 'tab' as const,
  groupLabel: 'outreach.personTab.title',
  priority: 35,
}

export const injectionTable: ModuleInjectionTable = {
  'detail:customers.person:tabs': [personTab],
  'customers.person.detail:tabs': [personTab],
  'data-table:prospects.work-list:columns': {
    widgetId: 'outreach.injection.work-list-columns',
    priority: 40,
  },
  'prospects.prospect:workspace': {
    widgetId: 'outreach.injection.prospect-workspace',
    priority: 50,
  },
  'data-table:prospects.work-list:row-actions': {
    widgetId: 'outreach.injection.work-list-row-actions',
    priority: 40,
  },
}

export default injectionTable
