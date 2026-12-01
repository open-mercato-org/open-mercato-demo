import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import { findOneWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { User } from '@open-mercato/core/modules/auth/data/entities'

export async function isAgentPrincipal(
  em: EntityManager,
  scope: { tenantId: string; organizationId: string },
  userId: string | null,
): Promise<boolean> {
  if (!userId) return false
  const user = await findOneWithDecryption(
    em,
    User,
    { id: userId, tenantId: scope.tenantId, deletedAt: null } as FilterQuery<User>,
    {},
    { tenantId: scope.tenantId, organizationId: scope.organizationId },
  )
  return user?.kind === 'agent'
}
