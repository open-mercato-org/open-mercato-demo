import type { ModuleInjectionTable } from '@open-mercato/shared/modules/widgets/injection'

export const injectionTable: ModuleInjectionTable = {
  'detail:customers.deal:status-badges': [
    {
      widgetId: 'delivery_projects.injection.deal-project-card',
      priority: 40,
    },
  ],
  'detail:customers.company:tabs': [
    {
      widgetId: 'delivery_projects.injection.company-projects-tab',
      kind: 'tab',
      groupLabel: 'delivery_projects.companyTab.title',
      priority: 30,
    },
  ],
}

export default injectionTable
