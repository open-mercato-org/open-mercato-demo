import type { ModuleInjectionTable } from '@open-mercato/shared/modules/widgets/injection'

export const injectionTable: ModuleInjectionTable = {
  'backend:layout:top': { widgetId: 'selena_demo.injection.claim-insight', priority: 50 },
}

export default injectionTable
