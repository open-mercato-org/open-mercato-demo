import type { ModuleInjectionTable } from '@open-mercato/shared/modules/widgets/injection'

const personCard = {
  widgetId: 'prospects.injection.person-prospect-card',
  kind: 'tab' as const,
  groupLabel: 'prospects.personTab.title',
  priority: 40,
}

const companyFacts = {
  widgetId: 'prospects.injection.company-facts-tab',
  kind: 'tab' as const,
  groupLabel: 'prospects.companyTab.title',
  priority: 40,
}

export const injectionTable: ModuleInjectionTable = {
  'detail:customers.person:tabs': [personCard],
  'customers.person.detail:tabs': [personCard],
  'detail:customers.company:tabs': [companyFacts],
  'customers.company.detail:tabs': [companyFacts],
}

export default injectionTable
