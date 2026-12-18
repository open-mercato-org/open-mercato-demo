import type { ModuleSetupConfig } from '@open-mercato/shared/modules/setup'

export const setup: ModuleSetupConfig = {
  defaultRoleFeatures: {
    superadmin: ['crm_demo.*'],
    admin: ['crm_demo.*'],
    employee: ['crm_demo.view'],
  },
}

export default setup
