import type { EntityManager } from '@mikro-orm/postgresql'
import { NORDIS_RESET_TABLES, buildResetStatement } from './resetTables'
import { queryRows } from './db'
import { NORDIS_DEMO_MODULE_ID } from './constants'
import { NORDIS_LOT_ALERT_CONFIG_PREFIX } from './lotAlerts'
import { NORDIS_GOODWILL_CONFIG_PREFIX } from './remedies'

export const NORDIS_RESET_CONFIG_PREFIXES = [NORDIS_LOT_ALERT_CONFIG_PREFIX, NORDIS_GOODWILL_CONFIG_PREFIX] as const

export type ResetSummary = Array<{ table: string; deleted: number }>

async function listExistingTables(em: EntityManager): Promise<Set<string>> {
  const rows = await queryRows<{ table_name: string }>(
    em,
    `select table_name from information_schema.columns
      where table_schema = current_schema() and column_name = 'tenant_id'`,
  )
  return new Set(rows.map((row) => row.table_name))
}

function readAffectedRows(result: unknown): number {
  if (result && typeof result === 'object') {
    const affected = (result as { affectedRows?: unknown }).affectedRows
    if (typeof affected === 'number') return affected
    const rowCount = (result as { rowCount?: unknown }).rowCount
    if (typeof rowCount === 'number') return rowCount
  }
  return 0
}

export async function resetNordisTenantData(em: EntityManager, tenantId: string): Promise<ResetSummary> {
  const existing = await listExistingTables(em)
  const summary: ResetSummary = []
  await em.transactional(async (tem) => {
    const connection = tem.getConnection()
    const trx = tem.getTransactionContext()
    for (const table of NORDIS_RESET_TABLES) {
      if (!existing.has(table)) continue
      const result = await connection.execute(buildResetStatement(table), [tenantId], 'run', trx)
      summary.push({ table, deleted: readAffectedRows(result) })
    }
    let configsDeleted = 0
    for (const prefix of NORDIS_RESET_CONFIG_PREFIXES) {
      const result = await connection.execute(
        'delete from module_configs where module_id = ? and tenant_id = ? and name like ?',
        [NORDIS_DEMO_MODULE_ID, tenantId, `${prefix}%`],
        'run',
        trx,
      )
      configsDeleted += readAffectedRows(result)
    }
    summary.push({ table: 'module_configs', deleted: configsDeleted })
  })
  return summary
}
