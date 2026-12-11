import type { EntityManager } from '@mikro-orm/postgresql'
import type { NordisClaimListFact } from '../data/validators'
import { NORDIS_CLAIM_MILESTONES } from './claimHandlingWorkflow'
import { parseMilestonesReached } from './claimInsight'
import { queryRows, readStringColumn, type SqlParam } from './db'
import { resolveCustomerCountries } from './lotAlerts'

const MILESTONE_ORDER = new Map<string, number>(NORDIS_CLAIM_MILESTONES.map((milestone) => [milestone.key, milestone.order]))

export function latestMilestone(reached: ReadonlyArray<{ key: string }>): string | null {
  let best: { key: string; order: number } | null = null
  for (const entry of reached) {
    const order = MILESTONE_ORDER.get(entry.key)
    if (order === undefined) continue
    if (!best || order > best.order) best = { key: entry.key, order }
  }
  return best?.key ?? null
}

function placeholders(values: readonly unknown[]): string {
  return values.map(() => '?').join(', ')
}

export async function loadClaimListFacts(params: {
  em: EntityManager
  tenantId: string
  organizationIds: readonly string[] | null
  claimIds: readonly string[]
  waitingClaimIds: ReadonlySet<string>
}): Promise<NordisClaimListFact[]> {
  const { em, tenantId, claimIds } = params
  if (claimIds.length === 0) return []
  if (params.organizationIds && params.organizationIds.length === 0) return []
  const claimParams: SqlParam[] = [tenantId, ...claimIds]
  let orgFilter = ''
  if (params.organizationIds) {
    orgFilter = ` and c.organization_id in (${placeholders(params.organizationIds)})`
    claimParams.push(...params.organizationIds)
  }
  const claims = await queryRows<Record<string, unknown>>(
    em,
    `select c.id, c.organization_id, c.customer_id,
            (select l.lot_number from warranty_claim_lines l
              where l.claim_id = c.id and l.tenant_id = c.tenant_id and l.deleted_at is null and l.lot_number is not null
              order by l.line_no asc limit 1) as lot_number,
            (select l.sku from warranty_claim_lines l
              where l.claim_id = c.id and l.tenant_id = c.tenant_id and l.deleted_at is null
              order by l.line_no asc limit 1) as sku
       from warranty_claims c
      where c.tenant_id = ? and c.id in (${placeholders(claimIds)}) and c.deleted_at is null${orgFilter}`,
    claimParams,
  )
  if (claims.length === 0) return []
  const visibleIds = claims.map((row) => String(row.id))
  const processRows = await queryRows<Record<string, unknown>>(
    em,
    `select w.context ->> 'claimId' as claim_id, p.milestones_reached
       from workflow_instances w
       join process_instances p on p.workflow_instance_id = w.id and p.tenant_id = w.tenant_id and p.deleted_at is null
      where w.tenant_id = ? and w.deleted_at is null and w.context ->> 'claimId' in (${placeholders(visibleIds)})
      order by p.created_at asc`,
    [tenantId, ...visibleIds],
  )
  const milestones = new Map<string, string | null>()
  for (const row of processRows) {
    const claimId = readStringColumn(row, 'claim_id')
    if (claimId) milestones.set(claimId, latestMilestone(parseMilestonesReached(row.milestones_reached)))
  }
  const customers = claims
    .map((row) => ({ customerId: readStringColumn(row, 'customer_id'), organizationId: readStringColumn(row, 'organization_id') }))
    .filter((entry): entry is { customerId: string; organizationId: string } => !!entry.customerId && !!entry.organizationId)
  const countries = await resolveCustomerCountries(em, tenantId, customers)
  return claims.map((row) => {
    const claimId = String(row.id)
    const customerId = readStringColumn(row, 'customer_id')
    return {
      claimId,
      country: customerId ? countries.get(customerId) ?? null : null,
      sku: readStringColumn(row, 'sku'),
      lotNumber: readStringColumn(row, 'lot_number'),
      milestone: milestones.get(claimId) ?? null,
      waitingForMe: params.waitingClaimIds.has(claimId),
    }
  })
}
