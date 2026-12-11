import type { EntityManager } from '@mikro-orm/postgresql'
import type { NordisDashboard, NordisGoodwillRecord } from '../data/validators'
import { NORDIS_DEMO_CURRENCY, NORDIS_REJECTION_REASON_APPLICATION_ERROR } from './constants'
import { queryRows, readStringColumn, type SqlParam } from './db'
import { listGoodwillLedger } from './goodwillLedger'
import { listLotAlerts, resolveCustomerCountries } from './lotAlerts'

export const NORDIS_DECISION_STATUSES = ['approved', 'rejected', 'info_requested'] as const

export type DashboardClaimFact = {
  claimId: string
  status: string
  rejectionReasonCode: string | null
  submittedAt: string | null
  firstDecisionAt: string | null
  claimedAmount: number
  country?: string | null
}

const HOUR_MS = 60 * 60 * 1000

export const NORDIS_DASHBOARD_STATUS_ORDER = ['submitted', 'in_review', 'info_requested', 'approved', 'rejected', 'resolved', 'closed'] as const

function roundTo(value: number, digits: number): number {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

export function decisionHours(claim: DashboardClaimFact): number | null {
  if (!claim.submittedAt || !claim.firstDecisionAt) return null
  const submitted = Date.parse(claim.submittedAt)
  const decided = Date.parse(claim.firstDecisionAt)
  if (Number.isNaN(submitted) || Number.isNaN(decided) || decided < submitted) return null
  return (decided - submitted) / HOUR_MS
}

export function isApplicationErrorRejection(claim: Pick<DashboardClaimFact, 'status' | 'rejectionReasonCode'>): boolean {
  return claim.rejectionReasonCode === NORDIS_REJECTION_REASON_APPLICATION_ERROR && (claim.status === 'rejected' || claim.status === 'closed')
}

export function computeDashboardKpis(params: {
  claims: readonly DashboardClaimFact[]
  goodwill: readonly NordisGoodwillRecord[]
  activeLotAlerts: number
  currency?: string
}): NordisDashboard {
  const { claims } = params
  const decided = claims.filter((claim) => claim.firstDecisionAt !== null)
  const durations = decided.map(decisionHours).filter((value): value is number => value !== null)
  const applicationErrors = claims.filter(isApplicationErrorRejection)
  const claimIds = new Set(claims.map((claim) => claim.claimId))
  const goodwill = params.goodwill.filter((record) => claimIds.has(record.claimId))
  const statusCounts = new Map<string, number>(NORDIS_DASHBOARD_STATUS_ORDER.map((status) => [status, 0]))
  for (const claim of claims) statusCounts.set(claim.status, (statusCounts.get(claim.status) ?? 0) + 1)
  const countryCounts = new Map<string, number>()
  for (const claim of claims) {
    const country = claim.country?.trim().toUpperCase()
    if (country) countryCounts.set(country, (countryCounts.get(country) ?? 0) + 1)
  }
  return {
    demoData: true,
    claimCount: claims.length,
    decidedCount: decided.length,
    avgHoursToDecision: durations.length > 0 ? roundTo(durations.reduce((sum, value) => sum + value, 0) / durations.length, 1) : null,
    applicationErrorShare: decided.length > 0 ? roundTo(applicationErrors.length / decided.length, 3) : null,
    creditNotesAvoidedValue: roundTo(applicationErrors.reduce((sum, claim) => sum + claim.claimedAmount, 0), 2),
    activeLotAlerts: params.activeLotAlerts,
    goodwillOffers: goodwill.length,
    goodwillSalesValue: roundTo(goodwill.reduce((sum, record) => sum + record.estimatedOrderValue, 0), 2),
    currency: params.currency ?? NORDIS_DEMO_CURRENCY,
    byStatus: Array.from(statusCounts.entries()).map(([status, count]) => ({ status, count })),
    byCountry: Array.from(countryCounts.entries())
      .map(([country, count]) => ({ country, count }))
      .sort((left, right) => right.count - left.count || left.country.localeCompare(right.country)),
  }
}

export async function loadDashboardClaimFacts(
  em: EntityManager,
  tenantId: string,
  organizationIds: readonly string[] | null,
): Promise<DashboardClaimFact[]> {
  if (organizationIds && organizationIds.length === 0) return []
  const params: SqlParam[] = [...NORDIS_DECISION_STATUSES, tenantId]
  let orgFilter = ''
  if (organizationIds) {
    orgFilter = ` and c.organization_id in (${organizationIds.map(() => '?').join(', ')})`
    params.push(...organizationIds)
  }
  const rows = await queryRows<Record<string, unknown>>(
    em,
    `select c.id, c.organization_id, c.customer_id, c.status, c.rejection_reason_code, c.submitted_at,
            (select min(e.created_at) from warranty_claim_events e
              where e.claim_id = c.id and e.tenant_id = c.tenant_id and e.kind = 'status_changed'
                and e.payload ->> 'to' in (${NORDIS_DECISION_STATUSES.map(() => '?').join(', ')})) as first_decision_at,
            coalesce((select sum(coalesce(l.credit_amount, 0)) from warranty_claim_lines l
              where l.claim_id = c.id and l.tenant_id = c.tenant_id and l.deleted_at is null), 0) as claimed_amount
       from warranty_claims c
      where c.tenant_id = ? and c.deleted_at is null and c.status <> 'draft'${orgFilter}`,
    params,
  )
  const customers = rows
    .map((row) => ({ customerId: readStringColumn(row, 'customer_id'), organizationId: readStringColumn(row, 'organization_id') }))
    .filter((entry): entry is { customerId: string; organizationId: string } => !!entry.customerId && !!entry.organizationId)
  const countries = customers.length > 0 ? await resolveCustomerCountries(em, tenantId, customers) : new Map<string, string>()
  return rows.map((row) => {
    const customerId = readStringColumn(row, 'customer_id')
    return {
      claimId: String(row.id),
      status: readStringColumn(row, 'status') ?? 'unknown',
      rejectionReasonCode: readStringColumn(row, 'rejection_reason_code'),
      submittedAt: readStringColumn(row, 'submitted_at'),
      firstDecisionAt: readStringColumn(row, 'first_decision_at'),
      claimedAmount: Number(row.claimed_amount ?? 0) || 0,
      country: customerId ? countries.get(customerId) ?? null : null,
    }
  })
}

export async function loadNordisDashboard(
  em: EntityManager,
  tenantId: string,
  organizationIds: readonly string[] | null,
): Promise<NordisDashboard> {
  const [claims, goodwill, alerts] = await Promise.all([
    loadDashboardClaimFacts(em, tenantId, organizationIds),
    listGoodwillLedger(em, tenantId),
    listLotAlerts(em, tenantId),
  ])
  return computeDashboardKpis({
    claims,
    goodwill,
    activeLotAlerts: alerts.filter((alert) => alert.status === 'active').length,
  })
}
