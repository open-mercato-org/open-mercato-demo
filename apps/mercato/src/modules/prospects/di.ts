import { asFunction, asValue } from 'awilix'
import type { EntityManager } from '@mikro-orm/postgresql'
import type { AppContainer } from '@open-mercato/shared/lib/di/container'
import { createProspectScorer } from './lib/scorer'
import { createProspectService, PROSPECT_SERVICE_KEY } from './lib/prospectService'
import { PROSPECT_SCORER_KEY } from './lib/rescore'

export { PROSPECT_SERVICE_KEY, PROSPECT_SCORER_KEY }

export function register(container: AppContainer) {
  container.register({
    [PROSPECT_SCORER_KEY]: asValue(createProspectScorer()),
    [PROSPECT_SERVICE_KEY]: asFunction((cradle: { em: EntityManager } & Record<string, unknown>) =>
      createProspectService(
        () => cradle.em,
        () => ({ resolve: <T = unknown>(name: string) => cradle[name] as T }),
      ),
    )
      .scoped()
      .proxy(),
  })
}
