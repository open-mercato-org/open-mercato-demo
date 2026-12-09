import type { EntityManager } from '@mikro-orm/postgresql'
import { SELENA_RESET_TABLES, buildResetStatement } from './resetTables'
import { queryRows } from './db'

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

export async function resetSelenaTenantData(em: EntityManager, tenantId: string): Promise<ResetSummary> {
  const existing = await listExistingTables(em)
  const summary: ResetSummary = []
  await em.transactional(async (tem) => {
    const connection = tem.getConnection()
    const trx = tem.getTransactionContext()
    for (const table of SELENA_RESET_TABLES) {
      if (!existing.has(table)) continue
      const result = await connection.execute(buildResetStatement(table), [tenantId], 'run', trx)
      summary.push({ table, deleted: readAffectedRows(result) })
    }
  })
  return summary
}
