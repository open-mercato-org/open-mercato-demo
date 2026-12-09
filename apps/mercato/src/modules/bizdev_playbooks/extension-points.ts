import {
  crudFormExtensionHost,
  dataTableExtensionHost,
  defineModuleExtensionPoints,
  injectionExtensionHost,
} from '@open-mercato/shared/modules/widgets/extension-points'

export const extensionPoints = defineModuleExtensionPoints({
  moduleId: 'bizdev_playbooks',
  hosts: {
    strategyDetailActions: injectionExtensionHost({
      family: 'detail',
      spotId: 'bizdev_playbooks.strategy.detail:actions',
      supported: ['render-widget'],
      contextContract: 'bizdev_playbooks.strategy.detail.v1',
      source: 'components/StrategyDetail.tsx',
    }),
    strategyDetailActivity: injectionExtensionHost({
      family: 'detail',
      spotId: 'bizdev_playbooks.strategy.detail:activity',
      supported: ['render-widget'],
      contextContract: 'bizdev_playbooks.strategy.detail.v1',
      source: 'components/StrategyDetail.tsx',
    }),
    strategiesTable: dataTableExtensionHost({
      tableId: 'bizdev_playbooks.strategies.list',
      source: 'components/StrategiesTable.tsx',
    }),
    hooksTable: dataTableExtensionHost({
      tableId: 'bizdev_playbooks.hooks.list',
      source: 'components/HooksTable.tsx',
    }),
    hookForm: crudFormExtensionHost({
      entityId: 'bizdev_playbooks.bizdev_hook',
      spotId: 'crud-form:bizdev_playbooks.bizdev_hook',
      source: 'components/HookForm.tsx',
    }),
  },
})

export default extensionPoints
