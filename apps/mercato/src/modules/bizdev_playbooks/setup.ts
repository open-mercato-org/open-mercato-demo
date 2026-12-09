import type { ModuleSetupConfig } from '@open-mercato/shared/modules/setup'
import { ensureRoles } from '@open-mercato/core/modules/auth/lib/setup-app'
import {
  BIZDEV_MANAGER_ROLE,
  BIZDEV_OPERATOR_ROLE,
  BIZDEV_OWNER_ROLE,
  BIZDEV_PLAYBOOKS_VIEW_FEATURES,
  BIZDEV_ROLE_NAMES,
} from './lib/roles'
import { seedBizdevPlaybooks } from './lib/seeds'

const BIZDEV_CRM_FEATURES = [
  'customers.people.view',
  'customers.people.manage',
  'customers.companies.view',
  'customers.companies.manage',
  'customers.deals.view',
  'customers.deals.manage',
  'customers.interactions.view',
  'customers.interactions.manage',
  'customers.activities.view',
  'customers.pipelines.view',
  'customers.roles.view',
  'workflows.tasks.view',
  'dashboards.view',
  'auth.users.list',
]

export const setup: ModuleSetupConfig = {
  defaultRoleFeatures: {
    superadmin: ['bizdev_playbooks.*'],
    admin: ['bizdev_playbooks.*'],
    employee: [...BIZDEV_PLAYBOOKS_VIEW_FEATURES],
    [BIZDEV_MANAGER_ROLE]: ['bizdev_playbooks.*', ...BIZDEV_CRM_FEATURES, 'dashboards.configure'],
    [BIZDEV_OWNER_ROLE]: [...BIZDEV_PLAYBOOKS_VIEW_FEATURES, ...BIZDEV_CRM_FEATURES],
    [BIZDEV_OPERATOR_ROLE]: [...BIZDEV_PLAYBOOKS_VIEW_FEATURES, ...BIZDEV_CRM_FEATURES],
  },

  async seedDefaults({ em, tenantId }) {
    await ensureRoles(em, { tenantId, roleNames: [...BIZDEV_ROLE_NAMES] })
  },

  async seedExamples({ em, tenantId, organizationId }) {
    await seedBizdevPlaybooks(em, { tenantId, organizationId })
  },
}

export default setup
