import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import { findOneWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { DeliveryProject } from '../data/entities'
import type { DeliveryScope } from './runtime'

export async function findProjectByDeal(em: EntityManager, scope: DeliveryScope, dealId: string): Promise<DeliveryProject | null> {
  return findOneWithDecryption(
    em,
    DeliveryProject,
    { dealId, tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null } as FilterQuery<DeliveryProject>,
    {},
    scope,
  )
}
