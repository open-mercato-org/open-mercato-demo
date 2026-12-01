import type { AwilixContainer } from 'awilix'
import type { ModuleSetupConfig } from '@open-mercato/shared/modules/setup'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { seedDeliveryProjectsDemo } from './lib/seeds'

const logger = createLogger('delivery_projects').child({ component: 'setup' })

export const setup: ModuleSetupConfig = {
  defaultRoleFeatures: {
    superadmin: ['delivery_projects.*'],
    admin: ['delivery_projects.*'],
    employee: ['delivery_projects.view'],
    bizdev_manager: ['delivery_projects.*', 'auth.users.list'],
    bizdev_owner: ['delivery_projects.view', 'delivery_projects.manage', 'auth.users.list'],
    bizdev_operator: ['delivery_projects.view', 'delivery_projects.manage', 'auth.users.list'],
  },

  async seedExamples({ container, tenantId, organizationId }) {
    const result = await seedDeliveryProjectsDemo(container as AwilixContainer, { tenantId, organizationId })
    logger.info('Seeded delivery projects demo data', { ...result, tenantId, organizationId })
  },
}

export default setup
