import fs from 'node:fs'
import path from 'node:path'
import type { EntityManager } from '@mikro-orm/postgresql'
import { z } from 'zod'
import type { ModuleCli } from '@open-mercato/shared/modules/registry'
import { getCliModules } from '@open-mercato/shared/modules/registry'
import { createRequestContainer } from '@open-mercato/shared/lib/di/container'
import type { RbacService } from '@open-mercato/core/modules/auth/services/rbacService'
import { resolveSelenaDemoPasswords, SelenaDemoPasswordsMissingError } from './lib/env'
import { ensureSelenaTenant, findSelenaOrgIds, findSelenaTenantId, findUserIdByEmail } from './lib/seedTenant'
import { seedSelenaData } from './lib/seedData'
import { seedSelenaClaimProcess } from './lib/seedProcess'
import { seedSelenaHistory } from './lib/seedHistory'
import { seedSelenaProcessKpiHistory } from './lib/seedProcessHistory'
import { seedSelenaLeadProcess } from './lib/seedLeadProcess'
import { resetSelenaTenantData } from './lib/reset'
import { clearSelenaDemoSession } from './lib/clearSession'
import { collectSelenaStatus } from './lib/status'
import { receiveSelenaInboundEmail } from './lib/inbound'
import { loadSelenaClaim } from './lib/claimData'
import { queryFirst, readStringColumn } from './lib/db'
import { runSelenaCommand } from './lib/commandContext'
import type { ClaimCloseResult } from './data/validators'
import { approveSelenaClaimStep, approveSelenaLotAlert } from './lib/approve'
import { listLotAlerts } from './lib/lotAlerts'
import { retryFailedSelenaWorkflows } from './lib/retry'
import { readSelenaDemoSettings, writeSelenaDemoSettings } from './lib/settings'
import { LOT_ALERT_DECISION_KEYS, selenaFixtureIdSchema, SELENA_FIXTURE_IDS } from './data/validators'
import { SETTING_KEYS, parseLotAlertDecisions, parseSettingAssignments } from './lib/cliArgs'
import { SELENA_ADMIN_USER, SELENA_PRIMARY_ORG_KEY, SELENA_TENANT_NAME } from './lib/constants'

function log(message: string): void {
  console.log(`[selena_demo] ${message}`)
}

function runsFromAppDirectory(): boolean {
  if (fs.existsSync(path.join(process.cwd(), 'src', 'modules', 'selena_demo'))) return true
  console.error('[selena_demo] Run this command from apps/mercato. Uploaded files are stored relative to the current directory, and the app reads them from apps/mercato/storage.')
  process.exitCode = 2
  return false
}

async function runSeed(): Promise<void> {
  const passwords = resolveSelenaDemoPasswords()
  const container = await createRequestContainer()
  const em = container.resolve<EntityManager>('em')
  const tenant = await ensureSelenaTenant({ em, container, modules: getCliModules(), passwords, log })
  await seedSelenaData({ em, container, tenant, log })
  await seedSelenaClaimProcess({ em, container, tenant, log })
  await seedSelenaHistory({ em, container, tenant, log })
  await seedSelenaProcessKpiHistory({ em, tenantId: tenant.tenantId, orgIds: tenant.orgIds, adminUserId: tenant.adminUserId, log })
  await seedSelenaLeadProcess({ em, container, tenant, log })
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
    if (!runsFromAppDirectory()) return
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
    if (!runsFromAppDirectory()) return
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

const seedLeadProcess: ModuleCli = {
  command: 'seed-lead-process',
  help: 'Create the "Inbound lead qualification" process (sales example agents, goals and KPIs) with about two months of simulated history, without touching the rest of the demo data.',
  async run() {
    const container = await createRequestContainer()
    const em = container.resolve<EntityManager>('em')
    const tenantId = await requireTenantId(em)
    if (!tenantId) return
    const orgIds = await findSelenaOrgIds(em, tenantId)
    const adminUserId = await findUserIdByEmail(em, tenantId, SELENA_ADMIN_USER.email)
    if (!adminUserId || !orgIds.pl || !orgIds.iberia || !orgIds.ro) {
      console.error('[selena_demo] Demo organizations or admin user missing. Run "yarn mercato selena_demo seed" first.')
      process.exitCode = 1
      return
    }
    await seedSelenaLeadProcess({
      em,
      container,
      tenant: { tenantId, orgIds: { pl: orgIds.pl, iberia: orgIds.iberia, ro: orgIds.ro }, adminUserId, createdOrgKeys: [] },
      log,
    })
  },
}

const clearSession: ModuleCli = {
  command: 'clear-session',
  help: 'Remove what demo runs created on top of the seed (demo claims, their workflows, agent runs, proposals, messages, notifications, lot holds, goodwill and lot alert state), keeping seeded data, KPI history and configuration. Dry run unless --apply.',
  async run(argv) {
    const apply = argv.includes('--apply')
    const container = await createRequestContainer()
    const em = container.resolve<EntityManager>('em')
    const tenantId = await requireTenantId(em)
    if (!tenantId) return
    const summary = await clearSelenaDemoSession(em, tenantId, { apply })
    log(`${apply ? 'Cleared' : 'Dry run (pass --apply to delete)'}; demo session started ${summary.sessionStart ?? 'never'}`)
    for (const claim of summary.demoClaims) log(`  claim ${claim.claimNumber} (${claim.externalRef ?? 'no ref'}, ${claim.status})`)
    for (const row of summary.rows.filter((entry) => entry.count > 0)) log(`  ${row.table}: ${row.count}`)
    log(`  demo module configs (goodwill, lot alerts): ${summary.configs}`)
    log(`  lots back to available: ${summary.lotsRestored}`)
    if (apply) log(`  claim number sequences reset: ${summary.sequencesReset}`)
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
    log(`${parsed.data}: claim ${result.claimNumber ?? result.claimId} ${result.created ? 'created and submitted' : 'already exists'}; process ${result.processInstanceId ?? 'not started yet'}`)
  },
}

const inspect: ModuleCli = {
  command: 'inspect',
  help: `Print what the agents' get_claim tool returns for a fixture claim: yarn mercato selena_demo inspect <${SELENA_FIXTURE_IDS.join('|')}>`,
  async run(argv) {
    const parsed = selenaFixtureIdSchema.safeParse(argv[0])
    if (!parsed.success) {
      console.error(`[selena_demo] Usage: yarn mercato selena_demo inspect <${SELENA_FIXTURE_IDS.join('|')}>`)
      process.exitCode = 2
      return
    }
    const container = await createRequestContainer()
    const em = container.resolve<EntityManager>('em')
    const tenantId = await requireTenantId(em)
    if (!tenantId) return
    const row = await queryFirst<Record<string, unknown>>(
      em,
      'select id, organization_id from warranty_claims where tenant_id = ? and external_ref = ? and deleted_at is null order by created_at desc limit 1',
      [tenantId, parsed.data],
    )
    const claimId = readStringColumn(row, 'id')
    const organizationId = readStringColumn(row, 'organization_id')
    if (!claimId || !organizationId) {
      log(`${parsed.data}: no claim yet`)
      return
    }
    const claim = await loadSelenaClaim(em.fork(), { tenantId, organizationId }, claimId)
    console.log(JSON.stringify(claim, null, 2))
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

const close: ModuleCli = {
  command: 'close',
  help: 'Close a demo claim whose AI handling has finished (rejected, or approved with the remedy executed): yarn mercato selena_demo close <claim number or id>',
  async run(argv) {
    const ref = z.string().trim().min(1).max(64).safeParse(argv[0])
    if (!ref.success) {
      console.error('[selena_demo] Usage: yarn mercato selena_demo close <claim number or id>')
      process.exitCode = 2
      return
    }
    const container = await createRequestContainer()
    const em = container.resolve<EntityManager>('em')
    const tenantId = await requireTenantId(em)
    if (!tenantId) return
    const byId = z.string().uuid().safeParse(ref.data).success
    const row = await queryFirst<Record<string, unknown>>(
      em,
      `select id, organization_id from warranty_claims where tenant_id = ? and ${byId ? 'id' : 'claim_number'} = ? and deleted_at is null limit 1`,
      [tenantId, ref.data],
    )
    const claimId = readStringColumn(row, 'id')
    const organizationId = readStringColumn(row, 'organization_id')
    if (!claimId || !organizationId) {
      log(`${ref.data}: claim not found`)
      process.exitCode = 1
      return
    }
    try {
      const result = await runSelenaCommand<{ claimId: string }, ClaimCloseResult>(container, { tenantId, organizationId }, 'selena_demo.claim.close', { claimId })
      log(result.closed ? `${ref.data}: closed` : `${ref.data}: left open (${result.reason ?? result.status ?? 'unknown'})`)
      if (!result.closed) process.exitCode = 1
    } catch (error) {
      handleCliError(error)
    }
  },
}

const settings: ModuleCli = {
  command: 'settings',
  help: `Show or change demo settings: yarn mercato selena_demo settings [${SETTING_KEYS.map((key) => `${key}=<value>`).join(' ')}]`,
  async run(argv) {
    const container = await createRequestContainer()
    const em = container.resolve<EntityManager>('em')
    const tenantId = await requireTenantId(em)
    if (!tenantId) return
    if (argv.length === 0) {
      log(JSON.stringify(await readSelenaDemoSettings(container, tenantId)))
      return
    }
    const patch = parseSettingAssignments(argv)
    if (!patch) {
      console.error(`[selena_demo] Usage: yarn mercato selena_demo settings [${SETTING_KEYS.map((key) => `${key}=<value>`).join(' ')}]`)
      process.exitCode = 2
      return
    }
    log(JSON.stringify(await writeSelenaDemoSettings(container, tenantId, patch)))
  },
}

const alerts: ModuleCli = {
  command: 'alerts',
  help: 'List lot quality alerts and their status.',
  async run() {
    const container = await createRequestContainer()
    const em = container.resolve<EntityManager>('em')
    const tenantId = await requireTenantId(em)
    if (!tenantId) return
    const items = await listLotAlerts(em, tenantId)
    if (items.length === 0) log('No lot quality alerts')
    for (const alert of items) {
      log(`${alert.lotNumber} ${alert.status} claims=${alert.claimIds.length} countries=${alert.countries.join(',')} workflow=${alert.workflowInstanceId ?? '-'} decisions=${alert.decisions ? JSON.stringify(alert.decisions) : '-'}`)
    }
  },
}

const approveAlert: ModuleCli = {
  command: 'approve-alert',
  help: `Complete the QA decision of a lot quality alert as the quality manager: yarn mercato selena_demo approve-alert <lot> [--reject | ${LOT_ALERT_DECISION_KEYS.map((key) => `--reject-${key}`).join(' | ')}]`,
  async run(argv) {
    const lotNumber = argv[0]
    if (!lotNumber || lotNumber.startsWith('--')) {
      console.error('[selena_demo] Usage: yarn mercato selena_demo approve-alert <lot> [--reject]')
      process.exitCode = 2
      return
    }
    const container = await createRequestContainer()
    const em = container.resolve<EntityManager>('em')
    const tenantId = await requireTenantId(em)
    if (!tenantId) return
    const result = await approveSelenaLotAlert({ em, container, tenantId, lotNumber, decisions: parseLotAlertDecisions(argv.slice(1)) })
    if (result.kind === 'task') log(`${lotNumber}: QA decision task ${result.taskId} completed ${JSON.stringify(result.decisions)}`)
    else {
      log(`${lotNumber}: nothing to approve (${result.reason})`)
      process.exitCode = 1
    }
  },
}

const retry: ModuleCli = {
  command: 'retry',
  help: 'Retry every FAILED demo workflow run, or replay the current step of one run stuck after an agent step: retry [workflowInstanceId]',
  async run(argv) {
    const container = await createRequestContainer()
    const em = container.resolve<EntityManager>('em')
    const tenantId = await requireTenantId(em)
    if (!tenantId) return
    const instanceId = argv.find((arg) => !arg.startsWith('--'))
    if (instanceId && !z.string().uuid().safeParse(instanceId).success) {
      console.error('[selena_demo] retry expects a workflow instance UUID')
      return
    }
    const results = await retryFailedSelenaWorkflows({ em, container, tenantId, instanceId })
    if (results.length === 0) log(instanceId ? 'Run not found or not retryable (it waits for a task or proposal)' : 'No failed demo workflow runs')
    for (const result of results) log(`${result.workflowId} ${result.instanceId}: ${result.status}`)
  },
}

const kpiHistory: ModuleCli = {
  command: 'kpi-history',
  help: 'Add 90 days of claim process history (cases, agent runs, costs, proposals, corrections) so process KPIs and their analysis have data. Idempotent.',
  async run() {
    const container = await createRequestContainer()
    const em = container.resolve<EntityManager>('em')
    const tenantId = await requireTenantId(em)
    if (!tenantId) return
    const adminUserId = await findUserIdByEmail(em, tenantId, SELENA_ADMIN_USER.email)
    if (!adminUserId) {
      console.error('[selena_demo] The demo admin user was not found. Run "yarn mercato selena_demo seed" first.')
      process.exitCode = 1
      return
    }
    await seedSelenaProcessKpiHistory({ em, tenantId, orgIds: await findSelenaOrgIds(em, tenantId), adminUserId, log })
  },
}

export default [seed, reset, clearSession, seedLeadProcess, status, inject, inspect, approve, close, settings, alerts, approveAlert, retry, kpiHistory]
