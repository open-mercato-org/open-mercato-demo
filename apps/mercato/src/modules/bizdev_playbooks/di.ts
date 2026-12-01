import { asFunction } from 'awilix'
import type { EntityManager } from '@mikro-orm/postgresql'
import type { AppContainer } from '@open-mercato/shared/lib/di/container'
import {
  BIZDEV_HOOK_MATCHER,
  BIZDEV_PLAYBOOK_SERVICE,
  createBizdevHookMatcher,
  createBizdevPlaybookService,
  type BizdevPlaybookService,
} from './lib/playbookService'

export function register(container: AppContainer) {
  container.register({
    [BIZDEV_PLAYBOOK_SERVICE]: asFunction((cradle: { em: EntityManager }) =>
      createBizdevPlaybookService(() => cradle.em),
    )
      .scoped()
      .proxy(),
    [BIZDEV_HOOK_MATCHER]: asFunction((cradle: { bizdevPlaybookService: BizdevPlaybookService }) =>
      createBizdevHookMatcher(cradle.bizdevPlaybookService),
    )
      .scoped()
      .proxy(),
  })
}
