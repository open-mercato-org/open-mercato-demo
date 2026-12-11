import type { EntityManager } from '@mikro-orm/postgresql'
import type { AwilixContainer } from 'awilix'
import { createRequestContainer } from '@open-mercato/shared/lib/di/container'
import { getAuthFromRequest, type AuthContext } from '@open-mercato/shared/lib/auth/server'
import { resolveOrganizationScopeForRequest } from '@open-mercato/core/modules/directory/utils/organizationScope'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { NORDIS_TENANT_NAME } from './constants'

export type NordisRouteContext = {
  container: AwilixContainer
  em: EntityManager
  auth: NonNullable<AuthContext>
  tenantId: string
  userId: string
  selectedOrganizationId: string | null
  organizationIds: string[] | null
  allowedOrganizationIds: string[] | null
}

export async function resolveNordisRouteContext(
  req: Request,
  translate: (key: string, fallback?: string) => string,
): Promise<NordisRouteContext> {
  const auth = await getAuthFromRequest(req)
  if (!auth || !auth.tenantId || !auth.sub) {
    throw new CrudHttpError(401, { error: translate('nordis_demo.errors.unauthorized', 'Unauthorized') })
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

export async function isNordisDemoTenant(em: EntityManager, tenantId: string): Promise<boolean> {
  const rows = await em.getConnection().execute(
    'select 1 from tenants where id = ? and name = ? and deleted_at is null limit 1',
    [tenantId, NORDIS_TENANT_NAME],
  )
  return Array.isArray(rows) && rows.length > 0
}

export async function requireNordisDemoTenant(
  context: NordisRouteContext,
  translate: (key: string, fallback?: string) => string,
): Promise<void> {
  if (await isNordisDemoTenant(context.em, context.tenantId)) return
  throw new CrudHttpError(409, {
    error: translate('nordis_demo.errors.notDemoTenant', 'The Nordis demo runs only in the "Nordis Demo" tenant. Sign in as admin@demo.nordis.test.'),
    code: 'not_demo_tenant',
  })
}
