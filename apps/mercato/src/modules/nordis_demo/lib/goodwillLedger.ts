import { randomUUID } from 'node:crypto'
import type { EntityManager } from '@mikro-orm/postgresql'
import { nordisGoodwillRecordSchema, type NordisGoodwillRecord } from '../data/validators'
import { NORDIS_DEMO_MODULE_ID } from './constants'
import { queryRows } from './db'
import { NORDIS_GOODWILL_CONFIG_PREFIX } from './remedies'

export async function writeGoodwillLedger(em: EntityManager, tenantId: string, record: NordisGoodwillRecord): Promise<void> {
  await em.getConnection().execute(
    `insert into module_configs (id, module_id, name, value_json, tenant_id, organization_id, created_at, updated_at)
     values (?, ?, ?, ?::jsonb, ?, null, now(), now())
     on conflict (module_id, name, tenant_id) where tenant_id is not null
     do update set value_json = excluded.value_json, updated_at = now()`,
    [randomUUID(), NORDIS_DEMO_MODULE_ID, `${NORDIS_GOODWILL_CONFIG_PREFIX}${record.claimId}`, JSON.stringify(nordisGoodwillRecordSchema.parse(record)), tenantId],
  )
}

function parseValue(value: unknown): unknown {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

export async function listGoodwillLedger(em: EntityManager, tenantId: string): Promise<NordisGoodwillRecord[]> {
  const rows = await queryRows<{ value_json: unknown }>(
    em,
    'select value_json from module_configs where module_id = ? and name like ? and tenant_id = ?',
    [NORDIS_DEMO_MODULE_ID, `${NORDIS_GOODWILL_CONFIG_PREFIX}%`, tenantId],
  )
  const records: NordisGoodwillRecord[] = []
  for (const row of rows) {
    const parsed = nordisGoodwillRecordSchema.safeParse(parseValue(row.value_json))
    if (parsed.success) records.push(parsed.data)
  }
  return records
}
