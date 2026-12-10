import type { EntityManager } from '@mikro-orm/postgresql'
import type { AwilixContainer } from 'awilix'
import { createRequestContainer } from '@open-mercato/shared/lib/di/container'
import { getAuthFromRequest, type AuthContext } from '@open-mercato/shared/lib/auth/server'
import { resolveOrganizationScopeForRequest } from '@open-mercato/core/modules/directory/utils/organizationScope'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'

export type SelenaRouteContext = {
  container: AwilixContainer
  em: EntityManager
  auth: NonNullable<AuthContext>
  tenantId: string
  userId: string
  selectedOrganizationId: string | null
  organizationIds: string[] | null
  allowedOrganizationIds: string[] | null
}

export async function resolveSelenaRouteContext(
  req: Request,
  translate: (key: string, fallback?: string) => string,
): Promise<SelenaRouteContext> {
  const auth = await getAuthFromRequest(req)
  if (!auth || !auth.tenantId || !auth.sub) {
    throw new CrudHttpError(401, { error: translate('selena_demo.errors.unauthorized', 'Unauthorized') })
  }
  const container = await createRequestContainer()
  const scope = await resolveOrganizationScopeForRequest({ container, auth, request: req })
  return {
    container,
    em: container.resolve<EntityManager>('em'),
    auth,
    tenantId: auth.tenantId,
    userId: auth.sub,
    selectedOrganizationId: scope?.selectedId ?? auth.orgId ?? null,
    organizationIds: scope?.filterIds ?? null,
    allowedOrganizationIds: scope?.allowedIds ?? null,
  }
}
