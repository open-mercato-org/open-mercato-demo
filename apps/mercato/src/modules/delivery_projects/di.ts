import { asFunction } from 'awilix'
import type { EntityManager } from '@mikro-orm/postgresql'
import type { AppContainer } from '@open-mercato/shared/lib/di/container'
import { DELIVERY_PROJECTS_SERVICE_DI_KEY } from './data/constants'
import { createDeliveryProjectsService } from './lib/projectsService'

export function register(container: AppContainer) {
  container.register({
    [DELIVERY_PROJECTS_SERVICE_DI_KEY]: asFunction(({ em }: { em: EntityManager }) => createDeliveryProjectsService(em)).scoped().proxy(),
  })
}
