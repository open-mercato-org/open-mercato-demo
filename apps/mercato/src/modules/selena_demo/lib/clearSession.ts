import type { EntityManager } from '@mikro-orm/postgresql'
import { SELENA_DEMO_MODULE_ID } from './constants'
import { queryFirst, queryRows, type SqlParam } from './db'
import { SELENA_LOT_ALERT_CONFIG_PREFIX } from './lotAlerts'
import { SELENA_KPI_HISTORY_TRIGGER } from './processHistory'
import { LEAD_WORKFLOW_ID } from './leadProcess'
import { SELENA_GOODWILL_CONFIG_PREFIX } from './remedies'

/**
 * Clears what a demo run created on top of the seed, plus the optional claim
 * process KPI history (`kpi-history`), so the claim agents start with no runs,
 * traces or processes. It keeps the seeded data, the lead process history and
 * every configuration change (agent settings, process
 * goals, roles, channels). A demo claim is any claim that is not a seeded
 * historical one (`external_ref` `HIST-*`); the seed never starts workflow
 * instances, so every workflow instance in the tenant, and every agent run,
 * proposal and process instance bound to one, belongs to a demo run. Rows with
 * no link to a claim or a workflow (notifications, the goodwill customer note,
 * the reply translator runs, lot alerts) are matched from the first demo
 * activity on. Goodwill ledger entries are keyed by claim, so only the demo
 * claims' entries go; the seeded historical ones stay.
 */

export const SELENA_HISTORICAL_CLAIM_REF_PATTERN = 'HIST-%'

const DEMO_CLAIMS = `select id from warranty_claims where tenant_id = ? and coalesce(external_ref, '') not like '${SELENA_HISTORICAL_CLAIM_REF_PATTERN}'`
const DEMO_CLAIM_LINES = `select id from warranty_claim_lines where tenant_id = ? and claim_id in (${DEMO_CLAIMS})`
const DEMO_WORKFLOWS = 'select id from workflow_instances where tenant_id = ?'
const DEMO_RUNS = `select id from agent_runs where tenant_id = ? and workflow_instance_id in (${DEMO_WORKFLOWS})`
const DEMO_PROPOSALS = `select id from agent_proposals where tenant_id = ? and (run_id in (${DEMO_RUNS}) or workflow_instance_id in (${DEMO_WORKFLOWS}))`
const DEMO_MESSAGES = `select id from messages where tenant_id = ? and (
  (source_entity_type = 'selena_demo:claim' and source_entity_id in (${DEMO_CLAIMS}))
  or id in (select message_id from message_objects where entity_module = 'selena_demo' and entity_type = 'claim' and entity_id in (${DEMO_CLAIMS}))
)`
const DEMO_CLAIM_ATTACHMENTS = `select id from attachments where tenant_id = ? and entity_id = 'warranty_claims:warranty_claim' and record_id in (select id::text from warranty_claims where tenant_id = ? and coalesce(external_ref, '') not like '${SELENA_HISTORICAL_CLAIM_REF_PATTERN}')`
const CLAIM_KPI_HISTORY_WORKFLOWS = `select workflow_instance_id from process_instances where tenant_id = ? and idempotency_key like '${SELENA_KPI_HISTORY_TRIGGER}:%'`
const DEMO_CUSTOMER_COMMENTS = 'select id from customer_comments where tenant_id = ? and created_at >= ?'
const DEMO_AI_RUNS = `select id from ai_agent_runs where tenant_id = ? and agent_id like 'selena\\_demo.%' and created_at >= ?`
const DEMO_NOTIFICATION_MODULES = ['selena_demo', 'agent_orchestrator', 'warranty_claims', 'workflows'] as const

type Slot = 'tenant' | 'since'

type ClearStep = {
  table: string
  where: string
  slots: Slot[]
  timeBound?: boolean
}

function tenantSlots(count: number): Slot[] {
  return Array.from({ length: count }, () => 'tenant' as const)
}

function placeholderCount(sql: string): number {
  return (sql.match(/\?/g) ?? []).length
}

function step(table: string, where: string): ClearStep {
  return { table, where, slots: tenantSlots(placeholderCount(where)) }
}

function timedStep(table: string, where: string, slots: Slot[]): ClearStep {
  if (slots.length !== placeholderCount(where)) throw new Error(`[internal] Placeholder mismatch for ${table}`)
  return { table, where, slots, timeBound: true }
}

function searchIndexSteps(entityType: string, ids: string, idSlots: Slot[]): ClearStep[] {
  return ['entity_indexes', 'search_tokens'].map((table) => ({
    table,
    where: `tenant_id = ? and entity_type = '${entityType}' and entity_id in (${ids})`,
    slots: ['tenant', ...idSlots],
  }))
}

const textIds = (sql: string) => sql.replace(/^select id from/, 'select id::text from')

export const SELENA_CLEAR_SESSION_STEPS: readonly ClearStep[] = [
  step('agent_corrections', `tenant_id = ? and workflow_instance_id in (${CLAIM_KPI_HISTORY_WORKFLOWS})`),
  step('agent_proposals', `tenant_id = ? and workflow_instance_id in (${CLAIM_KPI_HISTORY_WORKFLOWS})`),
  step('agent_runs', `tenant_id = ? and workflow_instance_id in (${CLAIM_KPI_HISTORY_WORKFLOWS})`),
  step('process_instances', `tenant_id = ? and idempotency_key like '${SELENA_KPI_HISTORY_TRIGGER}:%'`),
  step('agent_tool_calls', `tenant_id = ? and agent_run_id in (${DEMO_RUNS})`),
  step('agent_spans', `tenant_id = ? and agent_run_id in (${DEMO_RUNS})`),
  step('agent_eval_results', `tenant_id = ? and agent_run_id in (${DEMO_RUNS})`),
  step('agent_guardrail_checks', `tenant_id = ? and (agent_run_id in (${DEMO_RUNS}) or proposal_id in (${DEMO_PROPOSALS}))`),
  step('agent_corrections', `tenant_id = ? and (agent_run_id in (${DEMO_RUNS}) or workflow_instance_id in (${DEMO_WORKFLOWS}))`),
  step('agent_run_artifacts', `tenant_id = ? and run_id in (${DEMO_RUNS})`),
  step('agent_run_sessions', `tenant_id = ? and run_id in (${DEMO_RUNS})`),
  step('agent_proposals', `id in (${DEMO_PROPOSALS})`),
  step('agent_runs', `id in (${DEMO_RUNS})`),
  step('process_instances', `tenant_id = ? and workflow_instance_id in (${DEMO_WORKFLOWS})`),
  step('user_tasks', `tenant_id = ? and workflow_instance_id in (${DEMO_WORKFLOWS})`),
  step('workflow_events', `tenant_id = ? and workflow_instance_id in (${DEMO_WORKFLOWS})`),
  step('step_instances', `tenant_id = ? and workflow_instance_id in (${DEMO_WORKFLOWS})`),
  step('workflow_branch_instances', `tenant_id = ? and workflow_instance_id in (${DEMO_WORKFLOWS})`),
  step('workflow_instances', 'tenant_id = ?'),
  step('message_recipients', `message_id in (${DEMO_MESSAGES})`),
  step('message_objects', `message_id in (${DEMO_MESSAGES})`),
  step('message_access_tokens', `message_id in (${DEMO_MESSAGES})`),
  step('message_confirmations', `message_id in (${DEMO_MESSAGES})`),
  ...searchIndexSteps('messages:message', textIds(DEMO_MESSAGES), tenantSlots(placeholderCount(DEMO_MESSAGES))),
  step('messages', `id in (${DEMO_MESSAGES})`),
  ...searchIndexSteps('attachments:attachment', textIds(DEMO_CLAIM_ATTACHMENTS), ['tenant', 'tenant']),
  step('attachments', `id in (${DEMO_CLAIM_ATTACHMENTS})`),
  step('sales_credit_memo_lines', `tenant_id = ? and credit_memo_id in (select credit_memo_id from warranty_claims where id in (${DEMO_CLAIMS}))`),
  step('sales_credit_memos', `tenant_id = ? and id in (select credit_memo_id from warranty_claims where id in (${DEMO_CLAIMS}))`),
  step('sales_order_adjustments', `tenant_id = ? and order_id in (select replacement_order_id from warranty_claims where id in (${DEMO_CLAIMS}))`),
  step('sales_document_addresses', `tenant_id = ? and order_id in (select replacement_order_id from warranty_claims where id in (${DEMO_CLAIMS}))`),
  step('sales_notes', `tenant_id = ? and order_id in (select replacement_order_id from warranty_claims where id in (${DEMO_CLAIMS}))`),
  step('sales_order_lines', `tenant_id = ? and order_id in (select replacement_order_id from warranty_claims where id in (${DEMO_CLAIMS}))`),
  step('sales_orders', `tenant_id = ? and id in (select replacement_order_id from warranty_claims where id in (${DEMO_CLAIMS}))`),
  step('warranty_claim_sla_signals', `tenant_id = ? and claim_id in (${DEMO_CLAIMS})`),
  step('warranty_claim_events', `tenant_id = ? and claim_id in (${DEMO_CLAIMS})`),
  ...searchIndexSteps('warranty_claims:warranty_claim_line', textIds(DEMO_CLAIM_LINES), tenantSlots(2)),
  step('warranty_claim_lines', `tenant_id = ? and claim_id in (${DEMO_CLAIMS})`),
  ...searchIndexSteps('warranty_claims:warranty_claim', textIds(DEMO_CLAIMS), ['tenant']),
  step('warranty_claims', `id in (${DEMO_CLAIMS})`),
  ...searchIndexSteps('customers:customer_comment', textIds(DEMO_CUSTOMER_COMMENTS), ['tenant', 'since']).map((entry) => ({ ...entry, timeBound: true })),
  timedStep('customer_comments', `id in (${DEMO_CUSTOMER_COMMENTS})`, ['tenant', 'since']),
  timedStep('ai_agent_run_tool_calls', `tenant_id = ? and run_id in (${DEMO_AI_RUNS})`, ['tenant', 'tenant', 'since']),
  timedStep('ai_agent_run_steps', `tenant_id = ? and run_id in (${DEMO_AI_RUNS})`, ['tenant', 'tenant', 'since']),
  timedStep('ai_agent_runs', `id in (${DEMO_AI_RUNS})`, ['tenant', 'since']),
  timedStep('ai_token_usage_events', `tenant_id = ? and agent_id like 'selena\\_demo.%' and created_at >= ?`, ['tenant', 'since']),
  step('agent_metric_rollups', `tenant_id = ? and agent_id like 'selena\\_demo.%'`),
  step('workflow_definition_metric_rollups', `tenant_id = ? and workflow_id like 'selena\\_demo\\_%' and workflow_id <> '${LEAD_WORKFLOW_ID}'`),
  timedStep(
    'notifications',
    `tenant_id = ? and created_at >= ? and source_module in (${DEMO_NOTIFICATION_MODULES.map((module) => `'${module}'`).join(', ')})`,
    ['tenant', 'since'],
  ),
]

export type ClearSessionSummary = {
  sessionStart: string | null
  demoClaims: Array<{ claimNumber: string; externalRef: string | null; status: string }>
  rows: Array<{ table: string; count: number }>
  configs: number
  lotsRestored: number
  sequencesReset: number
}

function bind(slots: Slot[], tenantId: string, since: Date | null): SqlParam[] {
  return slots.map((slot) => (slot === 'tenant' ? tenantId : since))
}

async function listExistingTables(em: EntityManager): Promise<Set<string>> {
  const rows = await queryRows<{ table_name: string }>(em, "select table_name from information_schema.tables where table_schema = current_schema()")
  return new Set(rows.map((row) => row.table_name))
}

async function findSessionStart(em: EntityManager, tenantId: string): Promise<Date | null> {
  const row = await queryFirst<{ started: Date | string | null }>(
    em,
    `select least(
       (select min(created_at) from warranty_claims where tenant_id = ? and coalesce(external_ref, '') not like '${SELENA_HISTORICAL_CLAIM_REF_PATTERN}'),
       (select min(created_at) from workflow_instances where tenant_id = ?)
     ) as started`,
    [tenantId, tenantId],
  )
  if (!row?.started) return null
  const started = row.started instanceof Date ? row.started : new Date(row.started)
  return Number.isNaN(started.getTime()) ? null : started
}

const CONFIG_WHERE = `module_id = ? and tenant_id = ? and (
  name in (select '${SELENA_GOODWILL_CONFIG_PREFIX}' || id::text from warranty_claims where id in (${DEMO_CLAIMS}))
  or (name like ? and created_at >= ?)
)`
const CONFIG_PARAMS = (tenantId: string, since: Date | null): SqlParam[] => [
  SELENA_DEMO_MODULE_ID,
  tenantId,
  tenantId,
  `${SELENA_LOT_ALERT_CONFIG_PREFIX}%`,
  since ?? new Date('9999-12-31T00:00:00Z'),
]

const CHANGED_LOTS_WHERE = `tenant_id = ? and metadata->>'selenaDemo' = 'true' and (status <> 'available' or metadata->>'notes' is not null)`

const SEQUENCE_RESET_SQL = `update warranty_claim_sequences seq
  set next_number = coalesce((
    select max(nullif(regexp_replace(claim.claim_number, '\\D', '', 'g'), '')::int)
      from warranty_claims claim
     where claim.tenant_id = seq.tenant_id and claim.organization_id = seq.organization_id
       and coalesce(claim.external_ref, '') like '${SELENA_HISTORICAL_CLAIM_REF_PATTERN}'
  ), 0) + 1,
  updated_at = now()
  where seq.tenant_id = ? and seq.claim_type = 'warranty'`

function readCount(row: { count: string | number } | null): number {
  return row ? Number(row.count) : 0
}

function readAffected(result: unknown): number {
  if (result && typeof result === 'object') {
    const affected = (result as { affectedRows?: unknown }).affectedRows
    if (typeof affected === 'number') return affected
    const rowCount = (result as { rowCount?: unknown }).rowCount
    if (typeof rowCount === 'number') return rowCount
  }
  return 0
}

export async function clearSelenaDemoSession(em: EntityManager, tenantId: string, options: { apply: boolean }): Promise<ClearSessionSummary> {
  const existing = await listExistingTables(em)
  const since = await findSessionStart(em, tenantId)
  const steps = SELENA_CLEAR_SESSION_STEPS.filter((entry) => existing.has(entry.table) && (since || !entry.timeBound))
  const demoClaims = await queryRows<{ claim_number: string; external_ref: string | null; status: string }>(
    em,
    `select claim_number, external_ref, status from warranty_claims where id in (${DEMO_CLAIMS}) order by created_at`,
    [tenantId],
  )
  const summary: ClearSessionSummary = {
    sessionStart: since ? since.toISOString() : null,
    demoClaims: demoClaims.map((row) => ({ claimNumber: row.claim_number, externalRef: row.external_ref, status: row.status })),
    rows: [],
    configs: readCount(await queryFirst(em, `select count(*) as count from module_configs where ${CONFIG_WHERE}`, CONFIG_PARAMS(tenantId, since))),
    lotsRestored: readCount(await queryFirst(em, `select count(*) as count from wms_inventory_lots where ${CHANGED_LOTS_WHERE}`, [tenantId])),
    sequencesReset: 0,
  }
  if (!options.apply) {
    for (const entry of steps) {
      const row = await queryFirst<{ count: string | number }>(em, `select count(*) as count from "${entry.table}" where ${entry.where}`, bind(entry.slots, tenantId, since))
      summary.rows.push({ table: entry.table, count: readCount(row) })
    }
    return summary
  }
  await em.transactional(async (tem) => {
    const connection = tem.getConnection()
    const trx = tem.getTransactionContext()
    summary.configs = readAffected(await connection.execute(`delete from module_configs where ${CONFIG_WHERE}`, CONFIG_PARAMS(tenantId, since), 'run', trx))
    for (const entry of steps) {
      const result = await connection.execute(`delete from "${entry.table}" where ${entry.where}`, bind(entry.slots, tenantId, since), 'run', trx)
      summary.rows.push({ table: entry.table, count: readAffected(result) })
    }
    summary.lotsRestored = readAffected(await connection.execute(
      `update wms_inventory_lots
          set status = 'available',
              metadata = jsonb_build_object('selenaDemo', true, 'note', metadata->>'note'),
              updated_at = now()
        where ${CHANGED_LOTS_WHERE}`,
      [tenantId],
      'run',
      trx,
    ))
    summary.sequencesReset = readAffected(await connection.execute(SEQUENCE_RESET_SQL, [tenantId], 'run', trx))
  })
  return summary
}
