import { randomUUID } from 'node:crypto'
import type { EntityManager } from '@mikro-orm/postgresql'
import type { AwilixContainer } from 'awilix'
import { findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { withAdvisoryXactLock } from '@open-mercato/shared/lib/db/advisoryLock'
import { CustomerAddress } from '@open-mercato/core/modules/customers/data/entities'
import { nordisLotAlertRecordSchema, type NordisLotAlertRecord } from '../data/validators'
import { NORDIS_DEMO_MODULE_ID, NORDIS_PRIMARY_ORG_KEY } from './constants'
import { queryRows, readStringColumn } from './db'
import { decideClusterAction, detectLotCluster, normalizeLotNumber, type ClusterAction, type ClusterClaim } from './cluster'
import { readNordisDemoSettings } from './settings'
import { findNordisOrgIds } from './seedTenant'

export const NORDIS_LOT_ALERT_CONFIG_PREFIX = 'lot_alert:'

export function lotAlertConfigName(lotNumber: string): string {
  return `${NORDIS_LOT_ALERT_CONFIG_PREFIX}${normalizeLotNumber(lotNumber)}`
}

function parseRecord(value: unknown): NordisLotAlertRecord | null {
  const raw = typeof value === 'string' ? safeJson(value) : value
  const parsed = nordisLotAlertRecordSchema.safeParse(raw)
  return parsed.success ? parsed.data : null
}

function safeJson(value: string): unknown {
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

export async function readLotAlert(em: EntityManager, tenantId: string, lotNumber: string): Promise<NordisLotAlertRecord | null> {
  const rows = await queryRows<{ value_json: unknown }>(
    em,
    'select value_json from module_configs where module_id = ? and name = ? and tenant_id = ? limit 1',
    [NORDIS_DEMO_MODULE_ID, lotAlertConfigName(lotNumber), tenantId],
  )
  return rows[0] ? parseRecord(rows[0].value_json) : null
}

export async function listLotAlerts(em: EntityManager, tenantId: string): Promise<NordisLotAlertRecord[]> {
  const rows = await queryRows<{ value_json: unknown }>(
    em,
    'select value_json from module_configs where module_id = ? and name like ? and tenant_id = ? order by created_at desc',
    [NORDIS_DEMO_MODULE_ID, `${NORDIS_LOT_ALERT_CONFIG_PREFIX}%`, tenantId],
  )
  return rows.map((row) => parseRecord(row.value_json)).filter((record): record is NordisLotAlertRecord => record !== null)
}

export async function findLotAlertById(em: EntityManager, tenantId: string, alertId: string): Promise<NordisLotAlertRecord | null> {
  const alerts = await listLotAlerts(em, tenantId)
  return alerts.find((alert) => alert.alertId === alertId) ?? null
}

export async function writeLotAlert(em: EntityManager, tenantId: string, record: NordisLotAlertRecord): Promise<void> {
  const value = JSON.stringify(nordisLotAlertRecordSchema.parse(record))
  await em.getConnection().execute(
    `insert into module_configs (id, module_id, name, value_json, tenant_id, organization_id, created_at, updated_at)
     values (?, ?, ?, ?::jsonb, ?, null, now(), now())
     on conflict (module_id, name, tenant_id) where tenant_id is not null
     do update set value_json = excluded.value_json, updated_at = now()`,
    [randomUUID(), NORDIS_DEMO_MODULE_ID, lotAlertConfigName(record.lotNumber), value, tenantId],
  )
}

export async function updateLotAlert(
  em: EntityManager,
  tenantId: string,
  lotNumber: string,
  patch: (record: NordisLotAlertRecord) => NordisLotAlertRecord,
): Promise<NordisLotAlertRecord | null> {
  return withAdvisoryXactLock(em, `nordis_lot_alert:${tenantId}:${normalizeLotNumber(lotNumber)}`, async (txEm) => {
    const current = await readLotAlert(txEm, tenantId, lotNumber)
    if (!current) return null
    const next = patch(current)
    await writeLotAlert(txEm, tenantId, next)
    return next
  })
}

export async function isLotAlertActive(em: EntityManager, tenantId: string, lotNumber: string | null): Promise<NordisLotAlertRecord | null> {
  if (!lotNumber) return null
  const record = await readLotAlert(em, tenantId, lotNumber)
  return record && record.status === 'active' ? record : null
}

export async function resolveCustomerCountries(
  em: EntityManager,
  tenantId: string,
  customers: ReadonlyArray<{ customerId: string; organizationId: string }>,
): Promise<Map<string, string>> {
  const byOrg = new Map<string, Set<string>>()
  for (const entry of customers) {
    const set = byOrg.get(entry.organizationId) ?? new Set<string>()
    set.add(entry.customerId)
    byOrg.set(entry.organizationId, set)
  }
  const countries = new Map<string, string>()
  for (const [organizationId, ids] of byOrg) {
    const addresses = await findWithDecryption(
      em,
      CustomerAddress,
      { entity: { $in: Array.from(ids) }, tenantId },
      undefined,
      { tenantId, organizationId },
    )
    const sorted = [...addresses].sort((left, right) => Number(right.isPrimary) - Number(left.isPrimary))
    for (const address of sorted) {
      const entityId = typeof address.entity === 'object' && address.entity ? address.entity.id : null
      if (!entityId || countries.has(entityId) || !address.country) continue
      countries.set(entityId, address.country.trim().toUpperCase())
    }
  }
  return countries
}

export async function loadClusterClaims(em: EntityManager, tenantId: string, lotNumber: string): Promise<ClusterClaim[]> {
  const rows = await queryRows<Record<string, unknown>>(
    em,
    `select distinct c.id, c.organization_id, c.customer_id, c.status, c.rejection_reason_code, c.created_at, l.lot_number
       from warranty_claim_lines l
       join warranty_claims c on c.id = l.claim_id and c.tenant_id = l.tenant_id
      where l.tenant_id = ? and upper(trim(l.lot_number)) = ? and l.deleted_at is null and c.deleted_at is null`,
    [tenantId, normalizeLotNumber(lotNumber)],
  )
  const customers = rows
    .map((row) => ({ customerId: readStringColumn(row, 'customer_id'), organizationId: readStringColumn(row, 'organization_id') }))
    .filter((entry): entry is { customerId: string; organizationId: string } => !!entry.customerId && !!entry.organizationId)
  const countries = await resolveCustomerCountries(em, tenantId, customers)
  return rows.map((row) => {
    const customerId = readStringColumn(row, 'customer_id')
    const created = row.created_at instanceof Date ? row.created_at : new Date(String(row.created_at))
    return {
      claimId: String(row.id),
      lotNumber: String(row.lot_number),
      createdAt: created,
      country: customerId ? countries.get(customerId) ?? null : null,
      status: String(row.status),
      rejectionReasonCode: readStringColumn(row, 'rejection_reason_code'),
    }
  })
}

export async function listClaimLotNumbers(em: EntityManager, tenantId: string, claimId: string): Promise<string[]> {
  const rows = await queryRows<{ lot_number: string | null }>(
    em,
    'select distinct lot_number from warranty_claim_lines where tenant_id = ? and claim_id = ? and lot_number is not null and deleted_at is null',
    [tenantId, claimId],
  )
  return rows.map((row) => row.lot_number).filter((lot): lot is string => !!lot && lot.trim().length > 0)
}

export type LotClusterEvaluation = { lotNumber: string; action: ClusterAction }

export async function evaluateLotClusterForClaim(params: {
  em: EntityManager
  container: Pick<AwilixContainer, 'resolve'>
  tenantId: string
  claimId: string
  now?: Date
}): Promise<LotClusterEvaluation[]> {
  const { em, container, tenantId, claimId } = params
  const settings = await readNordisDemoSettings(container, tenantId)
  const lots = await listClaimLotNumbers(em, tenantId, claimId)
  const results: LotClusterEvaluation[] = []
  for (const lotNumber of lots) {
    const action = await withAdvisoryXactLock(em, `nordis_lot_alert:${tenantId}:${normalizeLotNumber(lotNumber)}`, async (txEm) => {
      const claims = await loadClusterClaims(txEm, tenantId, lotNumber)
      const now = params.now ?? new Date()
      const cluster = detectLotCluster(claims, lotNumber, settings, now)
      const existing = await readLotAlert(txEm, tenantId, lotNumber)
      const decided = decideClusterAction({ cluster, existing, claimId, newAlertId: randomUUID(), now })
      if (decided.kind !== 'none') await writeLotAlert(txEm, tenantId, decided.record)
      return decided
    })
    results.push({ lotNumber: normalizeLotNumber(lotNumber), action })
  }
  return results
}

export async function resolveLotAlertOrganizationId(em: EntityManager, tenantId: string): Promise<string | null> {
  const orgIds = await findNordisOrgIds(em, tenantId)
  return orgIds[NORDIS_PRIMARY_ORG_KEY] ?? null
}
