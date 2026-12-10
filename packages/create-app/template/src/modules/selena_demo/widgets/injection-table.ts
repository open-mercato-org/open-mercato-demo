import type { ModuleInjectionTable } from '@open-mercato/shared/modules/widgets/injection'

export const injectionTable: ModuleInjectionTable = {
  'backend:layout:top': [
    { widgetId: 'selena_demo.injection.claim-insight', priority: 50 },
    { widgetId: 'selena_demo.injection.selena-theme', priority: 100 },
  ],
  'backend:sidebar:top': { widgetId: 'selena_demo.injection.selena-brand', priority: 100 },
  'data-table:warranty_claims.claims.list:columns': { widgetId: 'selena_demo.injection.claim-columns', priority: 40 },
}

export default injectionTable
