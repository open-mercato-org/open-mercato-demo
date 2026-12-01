import type { ModuleSetupConfig } from '@open-mercato/shared/modules/setup'

export const setup: ModuleSetupConfig = {
  defaultRoleFeatures: {
    superadmin: ['prospects.*'],
    admin: ['prospects.*'],
    employee: ['prospects.view'],
    bizdev_manager: ['prospects.*'],
    bizdev_owner: [
      'prospects.view',
      'prospects.companies.manage',
      'prospects.import',
      'prospects.facts.manage',
      'prospects.facts.confirm',
      'prospects.seats.manage',
      'prospects.connections.import',
      'prospects.warmth.set',
      'prospects.ownership.take_over',
      'prospects.ownership.delegate',
    ],
    bizdev_operator: ['prospects.view', 'prospects.facts.confirm', 'prospects.connections.import'],
  },
}

export default setup
