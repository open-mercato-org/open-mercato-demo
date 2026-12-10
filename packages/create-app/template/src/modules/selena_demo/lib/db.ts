import type { EntityManager } from '@mikro-orm/postgresql'

export type SqlParam = string | number | boolean | null | Date

export async function queryRows<Row extends Record<string, unknown>>(
  em: EntityManager,
  sql: string,
  params: readonly SqlParam[] = [],
): Promise<Row[]> {
  const rows = await em.getConnection().execute(sql, [...params])
  return Array.isArray(rows) ? (rows as Row[]) : []
}

export async function queryFirst<Row extends Record<string, unknown>>(
  em: EntityManager,
  sql: string,
  params: readonly SqlParam[] = [],
): Promise<Row | null> {
  const rows = await queryRows<Row>(em, sql, params)
  return rows[0] ?? null
}

export async function queryCount(em: EntityManager, sql: string, params: readonly SqlParam[] = []): Promise<number> {
  const row = await queryFirst<{ count: string | number }>(em, sql, params)
  return row ? Number(row.count) : 0
}

export function readStringColumn(row: Record<string, unknown> | null, column: string): string | null {
  if (!row) return null
  const value = row[column]
  if (typeof value === 'string' && value.length > 0) return value
  if (value instanceof Date) return value.toISOString()
  return null
}

export function readIsoTimestampColumn(row: Record<string, unknown> | null, column: string): string | null {
  const raw = readStringColumn(row, column)
  if (!raw) return null
  const parsed = new Date(raw)
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString()
}
