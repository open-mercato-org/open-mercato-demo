import type { EntityManager } from '@mikro-orm/postgresql'
import type { ModuleCli } from '@open-mercato/shared/modules/registry'
import { getCliModules } from '@open-mercato/shared/modules/registry'
import { createRequestContainer } from '@open-mercato/shared/lib/di/container'
import type { RbacService } from '@open-mercato/core/modules/auth/services/rbacService'
import { resolveSelenaDemoPasswords, SelenaDemoPasswordsMissingError } from './lib/env'
import { ensureSelenaTenant, findSelenaOrgIds, findSelenaTenantId } from './lib/seedTenant'
import { seedSelenaData } from './lib/seedData'
import { seedSelenaClaimProcess } from './lib/seedProcess'
import { resetSelenaTenantData } from './lib/reset'
import { collectSelenaStatus } from './lib/status'
import { receiveSelenaInboundEmail } from './lib/inbound'
import { approveSelenaClaimStep } from './lib/approve'
import { selenaFixtureIdSchema, SELENA_FIXTURE_IDS } from './data/validators'
import { SELENA_PRIMARY_ORG_KEY, SELENA_TENANT_NAME } from './lib/constants'

function log(message: string): void {
  console.log(`[selena_demo] ${message}`)
}

async function runSeed(): Promise<void> {
  const passwords = resolveSelenaDemoPasswords()
  const container = await createRequestContainer()
  const em = container.resolve<EntityManager>('em')
  const tenant = await ensureSelenaTenant({ em, container, modules: getCliModules(), passwords, log })
  await seedSelenaData({ em, container, tenant, log })
  await seedSelenaClaimProcess({ em, container, tenant, log })
  await container.resolve<RbacService>('rbacService').invalidateTenantCache(tenant.tenantId)
  log(`Seed complete for tenant ${tenant.tenantId}`)
}

async function requireTenantId(em: EntityManager): Promise<string | null> {
  const tenantId = await findSelenaTenantId(em)
  if (!tenantId) {
    console.error(`[selena_demo] Tenant "${SELENA_TENANT_NAME}" not found. Run "yarn mercato selena_demo seed" first.`)
    process.exitCode = 1
    return null
  }
  return tenantId
}

function handleCliError(error: unknown): void {
  if (error instanceof SelenaDemoPasswordsMissingError) {
    console.error(`[selena_demo] ${error.message.replace('[internal] ', '')}`)
    process.exitCode = 2
    return
  }
  throw error
}

const seed: ModuleCli = {
  command: 'seed',
  help: 'Create or complete the "Selena Demo" tenant, organizations, users, catalog, customers, lots and invoices (idempotent). Requires SELENA_DEMO_ADMIN_PASSWORD, SELENA_DEMO_ADVISOR_PASSWORD and SELENA_DEMO_QM_PASSWORD.',
  async run() {
    try {
      await runSeed()
    } catch (error) {
      handleCliError(error)
    }
  },
}

const reset: ModuleCli = {
  command: 'reset',
  help: 'Delete the demo tenant\'s business data (claims, processes, documents, stock, CRM, catalog) and seed it again.',
  async run() {
    try {
      resolveSelenaDemoPasswords()
      const container = await createRequestContainer()
      const em = container.resolve<EntityManager>('em')
      const tenantId = await findSelenaTenantId(em)
      if (tenantId) {
        const summary = await resetSelenaTenantData(em, tenantId)
        const total = summary.reduce((sum, entry) => sum + entry.deleted, 0)
        log(`Deleted ${total} rows across ${summary.length} tables`)
      } else {
        log(`Tenant "${SELENA_TENANT_NAME}" not found; seeding from scratch`)
      }
      await runSeed()
    } catch (error) {
      handleCliError(error)
    }
  },
}

const status: ModuleCli = {
  command: 'status',
  help: 'Print demo data counts, workflow-safe command enablement and AI provider configuration.',
  async run() {
    const container = await createRequestContainer()
    const em = container.resolve<EntityManager>('em')
    const tenantId = await requireTenantId(em)
    if (!tenantId) return
    const result = await collectSelenaStatus(em, container, tenantId)
    log(`Tenant ${SELENA_TENANT_NAME} (${tenantId})`)
    for (const [label, count] of Object.entries(result.counts)) log(`  ${label}: ${count}`)
    for (const command of result.workflowCommands) log(`  workflow command ${command.commandId}: ${command.enabled ? 'enabled' : 'DISABLED'}`)
    log(`  AI provider: ${result.aiProvider.configured ? `configured (${result.aiProvider.providers.join(', ')})` : 'NOT configured'}`)
    if (result.workflowCommands.some((command) => !command.enabled) || !result.aiProvider.configured) process.exitCode = 1
  },
}

const inject: ModuleCli = {
  command: 'inject',
  help: `Simulate an inbound claim email from a fixture: yarn mercato selena_demo inject <${SELENA_FIXTURE_IDS.join('|')}>`,
  async run(argv) {
    const parsed = selenaFixtureIdSchema.safeParse(argv[0])
    if (!parsed.success) {
      console.error(`[selena_demo] Usage: yarn mercato selena_demo inject <${SELENA_FIXTURE_IDS.join('|')}>`)
      process.exitCode = 2
      return
    }
    const container = await createRequestContainer()
    const em = container.resolve<EntityManager>('em')
    const tenantId = await requireTenantId(em)
    if (!tenantId) return
    const orgIds = await findSelenaOrgIds(em, tenantId)
    const result = await receiveSelenaInboundEmail({
      em,
      container,
      tenantId,
      fallbackOrganizationId: orgIds[SELENA_PRIMARY_ORG_KEY] ?? null,
      input: { fixtureId: parsed.data },
    })
    log(`${parsed.data}: claim ${result.claimNumber ?? result.claimId} ${result.created ? 'created and submitted' : 'already exists'}`)
  },
}

const approve: ModuleCli = {
  command: 'approve',
  help: `Complete the pending review task or communicator proposal of a fixture claim as the demo role user: yarn mercato selena_demo approve <${SELENA_FIXTURE_IDS.join('|')}> [--reject]`,
  async run(argv) {
    const parsed = selenaFixtureIdSchema.safeParse(argv[0])
    if (!parsed.success) {
      console.error(`[selena_demo] Usage: yarn mercato selena_demo approve <${SELENA_FIXTURE_IDS.join('|')}> [--reject]`)
      process.exitCode = 2
      return
    }
    const container = await createRequestContainer()
    const em = container.resolve<EntityManager>('em')
    const tenantId = await requireTenantId(em)
    if (!tenantId) return
    const result = await approveSelenaClaimStep({
      em,
      container,
      tenantId,
      fixtureId: parsed.data,
      verdict: argv.includes('--reject') ? 'reject' : 'approve',
    })
    if (result.kind === 'task') log(`${parsed.data}: task ${result.stepId} completed (${result.verdict})`)
    else if (result.kind === 'proposal') log(`${parsed.data}: communicator proposal ${result.proposalId} ${result.verdict === 'approve' ? 'approved' : 'rejected'}`)
    else {
      log(`${parsed.data}: nothing to approve (${result.reason})`)
      process.exitCode = 1
    }
  },
}

export default [seed, reset, status, inject, approve]
