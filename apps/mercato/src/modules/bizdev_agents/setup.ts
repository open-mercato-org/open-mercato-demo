import type { ModuleSetupConfig } from '@open-mercato/shared/modules/setup'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { BIZDEV_AGENTS_FEATURES, WEB_FETCH_FEATURE, WEB_SEARCH_FEATURE } from './data/constants'
import { ensureBizdevProcesses } from './lib/processSeed'

const logger = createLogger('bizdev_agents').child({ component: 'setup' })

export const BIZDEV_AGENTS_ALL_FEATURES = Object.values(BIZDEV_AGENTS_FEATURES)

export const setup: ModuleSetupConfig = {
  defaultRoleFeatures: {
    superadmin: ['bizdev_agents.*'],
    admin: ['bizdev_agents.*'],
    bizdev_manager: [...BIZDEV_AGENTS_ALL_FEATURES, WEB_SEARCH_FEATURE, WEB_FETCH_FEATURE],
    bizdev_owner: [BIZDEV_AGENTS_FEATURES.run, BIZDEV_AGENTS_FEATURES.historyView, WEB_SEARCH_FEATURE, WEB_FETCH_FEATURE],
    bizdev_operator: [BIZDEV_AGENTS_FEATURES.historyView],
  },

  async seedDefaults({ tenantId, organizationId, container, em }) {
    try {
      const result = await ensureBizdevProcesses(container, em, { tenantId, organizationId })
      logger.info('BizDev agent processes ready', {
        tenantId,
        organizationId,
        processes: result.processes,
        principals: result.principals.length,
        denyDomains: result.denyDomains,
      })
    } catch (error) {
      logger.warn('Could not seed the BizDev agent processes; run `yarn mercato bizdev_agents setup-process`', {
        tenantId,
        organizationId,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  },
}

export default setup
