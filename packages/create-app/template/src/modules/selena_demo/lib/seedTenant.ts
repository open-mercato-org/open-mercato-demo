import type { EntityManager } from '@mikro-orm/postgresql'
import type { AppContainer } from '@open-mercato/shared/lib/di/container'
import type { EventBus } from '@open-mercato/events/types'
import { getDefaultEncryptionMaps, type Module } from '@open-mercato/shared/modules/registry'
import { runDatabaseTenantSetup } from '@open-mercato/shared/lib/db/setup'
import { isTenantDataEncryptionEnabled } from '@open-mercato/shared/lib/encryption/toggles'
import { Organization, Tenant } from '@open-mercato/core/modules/directory/data/entities'
import { rebuildHierarchyForTenant } from '@open-mercato/core/modules/directory/lib/hierarchy'
import {
  ensureCustomRoleAcls,
  ensureRoles,
  setupInitialTenant,
  upsertSetupEncryptionMaps,
} from '@open-mercato/core/modules/auth/lib/setup-app'
import { emailHashLookupValues } from '@open-mercato/core/modules/auth/lib/emailHash'
import {
  SELENA_ADMIN_USER,
  SELENA_DEMO_MODULE_ID,
  SELENA_DEMO_USERS,
  SELENA_ORGS,
  SELENA_PRIMARY_ORG_KEY,
  SELENA_ROLE_NAMES,
  SELENA_TENANT_NAME,
  type SelenaOrgKey,
} from './constants'
import { queryFirst, queryRows, readStringColumn } from './db'
import { runSelenaCommand } from './commandContext'

export type SelenaTenantState = {
  tenantId: string
  orgIds: Record<SelenaOrgKey, string>
  adminUserId: string
  createdOrgKeys: SelenaOrgKey[]
}

export type SeedLogger = (message: string) => void

export async function findSelenaTenantId(em: EntityManager): Promise<string | null> {
  const row = await queryFirst(em, 'select id from tenants where name = ? and deleted_at is null order by created_at asc limit 1', [SELENA_TENANT_NAME])
  return readStringColumn(row, 'id')
}

export async function findSelenaOrgIds(em: EntityManager, tenantId: string): Promise<Partial<Record<SelenaOrgKey, string>>> {
  const rows = await queryRows<{ id: string; name: string }>(
    em,
    'select id, name from organizations where tenant_id = ? and deleted_at is null',
    [tenantId],
  )
  const result: Partial<Record<SelenaOrgKey, string>> = {}
  for (const org of SELENA_ORGS) {
    const match = rows.find((row) => row.name === org.name)
    if (match) result[org.key] = String(match.id)
  }
  return result
}

export async function findUserIdByEmail(em: EntityManager, tenantId: string | null, email: string): Promise<string | null> {
  const hashes = emailHashLookupValues(email)
  if (hashes.length === 0) return null
  const placeholders = hashes.map(() => '?').join(', ')
  const tenantClause = tenantId ? 'and tenant_id = ?' : ''
  const params = tenantId ? [...hashes, tenantId] : hashes
  const row = await queryFirst(
    em,
    `select id from users where email_hash in (${placeholders}) ${tenantClause} and deleted_at is null limit 1`,
    params,
  )
  return readStringColumn(row, 'id')
}

type ModuleConfigValueService = {
  getValue: (moduleId: string, name: string, options?: { scope?: { tenantId?: string | null } }) => Promise<unknown>
  setValue: (moduleId: string, name: string, value: unknown, scope?: { tenantId?: string | null }) => Promise<unknown>
}

const SEEDED_DEFAULTS_CONFIG_KEY = 'seeded_default_org_ids'

function resolveModuleConfigService(container: AppContainer): ModuleConfigValueService {
  return container.resolve<ModuleConfigValueService>('moduleConfigService')
}

async function readSeededDefaultOrgIds(container: AppContainer, tenantId: string): Promise<Set<string>> {
  const value = await resolveModuleConfigService(container).getValue(SELENA_DEMO_MODULE_ID, SEEDED_DEFAULTS_CONFIG_KEY, { scope: { tenantId } })
  return new Set(Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [])
}

async function markSeededDefaultOrg(container: AppContainer, tenantId: string, organizationId: string): Promise<void> {
  const seeded = await readSeededDefaultOrgIds(container, tenantId)
  seeded.add(organizationId)
  await resolveModuleConfigService(container).setValue(SELENA_DEMO_MODULE_ID, SEEDED_DEFAULTS_CONFIG_KEY, [...seeded], { tenantId })
}

async function runSeedDefaultsForOrg(
  em: EntityManager,
  container: AppContainer,
  modules: Module[],
  tenantId: string,
  organizationId: string,
  log: SeedLogger,
): Promise<void> {
  const skipped: string[] = []
  for (const mod of modules) {
    const seedDefaults = mod.setup?.seedDefaults
    if (!seedDefaults) continue
    try {
      await runDatabaseTenantSetup({ em: em.fork(), tenantId, organizationId, container }, (context) => seedDefaults(context))
    } catch (error) {
      skipped.push(`${mod.id} (${error instanceof Error ? error.message.split('\n')[0] : 'unknown error'})`)
    }
  }
  await markSeededDefaultOrg(container, tenantId, organizationId)
  log(`  module defaults seeded for organization ${organizationId}`)
  if (skipped.length > 0) log(`  defaults already present or not org-scoped, skipped: ${skipped.join('; ')}`)
}

async function createOrganization(
  em: EntityManager,
  container: AppContainer,
  tenantId: string,
  name: string,
): Promise<string> {
  const tenantRef = em.getReference(Tenant, tenantId)
  const organization = em.create(
    Organization,
    { name, tenant: tenantRef, isActive: true, logoPreserveAspectRatio: false },
    { partial: true },
  )
  await em.persist(organization).flush()
  const organizationId = String(organization.id)
  await rebuildHierarchyForTenant(em, tenantId)
  const eventBus = container.resolve<EventBus>('eventBus')
  await eventBus.emit(
    'directory.organization.created',
    { id: organizationId, tenantId, organizationId },
    { persistent: true, tenantId, organizationId },
  )
  return organizationId
}

export async function ensureSelenaTenant(params: {
  em: EntityManager
  container: AppContainer
  modules: Module[]
  passwords: Map<string, string>
  log: SeedLogger
}): Promise<SelenaTenantState> {
  const { em, container, modules, passwords, log } = params
  const createdOrgKeys: SelenaOrgKey[] = []
  let tenantId = await findSelenaTenantId(em)

  if (!tenantId) {
    const existingAdmin = await findUserIdByEmail(em, null, SELENA_ADMIN_USER.email)
    if (existingAdmin) {
      throw new Error(`[internal] ${SELENA_ADMIN_USER.email} already exists outside the "${SELENA_TENANT_NAME}" tenant; remove it before seeding.`)
    }
    const primaryOrg = SELENA_ORGS.find((org) => org.key === SELENA_PRIMARY_ORG_KEY)
    if (!primaryOrg) throw new Error('[internal] Selena primary organization is not defined')
    const result = await setupInitialTenant(em, {
      orgName: primaryOrg.name,
      primaryUser: {
        email: SELENA_ADMIN_USER.email,
        password: passwords.get(SELENA_ADMIN_USER.email),
        displayName: SELENA_ADMIN_USER.name,
        confirm: true,
      },
      roleNames: [...SELENA_ROLE_NAMES],
      primaryUserRoles: [...SELENA_ADMIN_USER.roles],
      includeSuperadminRole: false,
      includeDerivedUsers: false,
      container,
      modules,
    })
    tenantId = result.tenantId
    const tenant = await em.findOne(Tenant, { id: tenantId })
    if (tenant) {
      tenant.name = SELENA_TENANT_NAME
      await em.persist(tenant).flush()
    }
    createdOrgKeys.push(primaryOrg.key)
    log(`Created tenant "${SELENA_TENANT_NAME}" (${tenantId}) with organization "${primaryOrg.name}"`)
  } else {
    await ensureRoles(em, { tenantId, roleNames: [...SELENA_ROLE_NAMES] })
    log(`Reusing tenant "${SELENA_TENANT_NAME}" (${tenantId})`)
  }

  const existingOrgs = await findSelenaOrgIds(em, tenantId)
  const orgIds: Partial<Record<SelenaOrgKey, string>> = { ...existingOrgs }
  for (const org of SELENA_ORGS) {
    if (orgIds[org.key]) continue
    orgIds[org.key] = await createOrganization(em, container, tenantId, org.name)
    createdOrgKeys.push(org.key)
    log(`Created organization "${org.name}"`)
  }
  const resolvedOrgIds = orgIds as Record<SelenaOrgKey, string>

  const seededDefaultOrgIds = await readSeededDefaultOrgIds(container, tenantId)
  const encryptionMaps = getDefaultEncryptionMaps(modules)
  for (const org of SELENA_ORGS) {
    const organizationId = resolvedOrgIds[org.key]
    if (seededDefaultOrgIds.has(organizationId)) continue
    if (isTenantDataEncryptionEnabled()) {
      await upsertSetupEncryptionMaps(em, tenantId, organizationId, encryptionMaps)
    }
    await runSeedDefaultsForOrg(em, container, modules, tenantId, organizationId, log)
  }
  await ensureCustomRoleAcls(em, tenantId, modules)

  const primaryOrgId = resolvedOrgIds[SELENA_PRIMARY_ORG_KEY]
  for (const user of SELENA_DEMO_USERS) {
    const existing = await findUserIdByEmail(em, tenantId, user.email)
    if (existing) continue
    const password = passwords.get(user.email)
    if (!password) throw new Error(`[internal] Missing password for ${user.email}`)
    await runSelenaCommand(container, { tenantId, organizationId: primaryOrgId }, 'auth.users.create', {
      email: user.email,
      name: user.name,
      password,
      organizationId: primaryOrgId,
      roles: [...user.roles],
    })
    log(`Created user ${user.email} (${user.roles.join(', ')})`)
  }

  const adminUserId = await findUserIdByEmail(em, tenantId, SELENA_ADMIN_USER.email)
  if (!adminUserId) throw new Error('[internal] Selena demo admin user could not be resolved')

  return { tenantId, orgIds: resolvedOrgIds, adminUserId, createdOrgKeys }
}
