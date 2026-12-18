import type { ModuleInjectionTable } from '@open-mercato/shared/modules/widgets/injection'

export const injectionTable: ModuleInjectionTable = {
  'backend:layout:top': [
    { widgetId: 'crm_demo.injection.theme', priority: 100 },
    { widgetId: 'crm_demo.injection.deck', priority: 90 },
    { widgetId: 'crm_demo.injection.ask-ai', priority: 80 },
    { widgetId: 'crm_demo.injection.dialogs', priority: 70 },
  ],
}

export default injectionTable
