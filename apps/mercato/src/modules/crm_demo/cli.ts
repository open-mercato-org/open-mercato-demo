import type { EntityManager } from '@mikro-orm/postgresql'
import type { ModuleCli } from '@open-mercato/shared/modules/registry'
import { createRequestContainer } from '@open-mercato/shared/lib/di/container'
import { resetDemo, seedDemo, seedCustomers } from './lib/seed'
import { createGeneratedOrder, findOrder, sendDraft, setAgentMode, tick, toDetail } from './lib/orders'
import type { CrmDemoScope } from './lib/route'

function log(message: string): void {
  console.log(`[crm_demo] ${message}`)
}

function readFlag(argv: string[], name: string): string | null {
  const prefix = `--${name}=`
  const inline = argv.find((arg) => arg.startsWith(prefix))
  if (inline) return inline.slice(prefix.length)
  const index = argv.indexOf(`--${name}`)
  return index >= 0 ? argv[index + 1] ?? null : null
}

async function resolveScopes(em: EntityManager, argv: string[]): Promise<CrmDemoScope[]> {
  const tenantId = readFlag(argv, 'tenant')
  const organizationId = readFlag(argv, 'org')
  if (tenantId && organizationId) return [{ tenantId, organizationId }]
  const rows = await em.getConnection().execute(
    `select o.id as organization_id, o.tenant_id from organizations o where o.deleted_at is null ${tenantId ? 'and o.tenant_id = ?' : ''} order by o.created_at asc limit 1`,
    tenantId ? [tenantId] : [],
  )
  const list = Array.isArray(rows) ? (rows as Array<{ organization_id: string; tenant_id: string }>) : []
  return list.map((row) => ({ tenantId: row.tenant_id, organizationId: row.organization_id }))
}

const seed: ModuleCli = {
  command: 'seed',
  help: 'Seed the roofing pipeline, 50 demo customers, the six starting deals and the demo workflows. Options: --tenant <id> --org <id> (default: first organization). Idempotent.',
  async run(argv) {
    const container = await createRequestContainer()
    const em = container.resolve<EntityManager>('em')
    const scopes = await resolveScopes(em, argv)
    if (!scopes.length) {
      console.error('[crm_demo] No organization found. Run "yarn mercato init" first.')
      process.exitCode = 1
      return
    }
    for (const scope of scopes) {
      const result = await seedDemo(container, scope)
      await seedCustomers(container, scope)
      log(`${result.created ? 'Seeded' : 'Already seeded'} organization ${scope.organizationId}`)
    }
  },
}

const reset: ModuleCli = {
  command: 'reset',
  help: 'Reset the demo: remove generated orders, deals and quotes, restore the six starting cards. Saved pricing rules stay. Options: --tenant <id> --org <id>.',
  async run(argv) {
    const container = await createRequestContainer()
    const em = container.resolve<EntityManager>('em')
    for (const scope of await resolveScopes(em, argv)) {
      await resetDemo(container, scope)
      log(`Reset organization ${scope.organizationId}`)
    }
  },
}

const smoke: ModuleCli = {
  command: 'smoke',
  help: 'Run one New order end to end (create → process → draft → send) and print the result. Options: --mode scripted|llm --tenant <id> --org <id>.',
  async run(argv) {
    const container = await createRequestContainer()
    const em = (container.resolve<EntityManager>('em')).fork()
    const [scope] = await resolveScopes(em, argv)
    if (!scope) return
    const mode = readFlag(argv, 'mode') === 'llm' ? 'llm' : 'scripted'
    await seedDemo(container, scope)
    await setAgentMode(em, scope, mode)
    const order = await createGeneratedOrder(container, em, scope)
    log(`Created #${order.orderNumber} for ${order.companyName}`)
    const started = Date.now()
    let detail = toDetail(order)
    while (Date.now() - started < 90000) {
      await new Promise((resolve) => setTimeout(resolve, 400))
      await tick(container, scope)
      const fresh = await findOrder(em.fork(), scope, order.id)
      if (!fresh) break
      detail = toDetail(fresh)
      if (detail.step === 'draft' || detail.step === 'waiting') break
    }
    log(`Step ${detail.step} after ${Date.now() - started} ms · quote ${detail.quoteNumber} · ${detail.quoteTotal} EUR · note ${detail.agentNote ?? '-'}`)
    log(`Extracted ${JSON.stringify(detail.extracted)}`)
    log(`Draft: ${detail.draftSubject}\n${detail.draftBody}`)
    if (detail.step === 'draft' && detail.draftSubject && detail.draftBody) {
      const sent = await sendDraft(container, scope, order.id, { subject: detail.draftSubject, body: detail.draftBody })
      log(`Sent: ${sent?.step}`)
    }
  },
}

export default [seed, reset, smoke]
