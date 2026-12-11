import type { ModuleInjectionTable } from '@open-mercato/shared/modules/widgets/injection'

export const injectionTable: ModuleInjectionTable = {
  'backend:layout:top': [
    { widgetId: 'nordis_demo.injection.claim-insight', priority: 50 },
    { widgetId: 'nordis_demo.injection.nordis-theme', priority: 100 },
  ],
  'backend:sidebar:top': { widgetId: 'nordis_demo.injection.nordis-brand', priority: 100 },
  'data-table:warranty_claims.claims.list:columns': { widgetId: 'nordis_demo.injection.claim-columns', priority: 40 },
}

export default injectionTable
