import type { EntityManager } from '@mikro-orm/postgresql'
import type { AppContainer } from '@open-mercato/shared/lib/di/container'
import { NORDIS_DEMO_CURRENCY, NORDIS_REJECTION_REASON_APPLICATION_ERROR, type NordisOrgKey } from './constants'
import { runNordisCommand, type NordisScope } from './commandContext'
import { findClaimByExternalRef } from './inbound'
import { findNordisCustomerScopeByEmail } from './claimData'
import { buildGoodwillRecord } from './remedies'
import { writeGoodwillLedger } from './goodwillLedger'
import type { SeedLogger, NordisTenantState } from './seedTenant'
import { NORDIS_CUSTOMERS } from '../seed/customers'
import { findNordisProduct } from '../seed/products'
import { NORDIS_HISTORICAL_CLAIMS, type NordisHistoricalClaimSeed } from '../seed/historicalClaims'

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS
const GOODWILL_SKU = 'FOAM-PRO65-W'
const GOODWILL_VALID_DAYS = 90
const CLOSE_AFTER_DECISION_HOURS = 48

export type HistoricalTimeline = { createdAt: Date; decidedAt: Date; closedAt: Date }

export function buildHistoricalTimeline(seed: Pick<NordisHistoricalClaimSeed, 'daysAgo' | 'decisionHours'>, now: Date): HistoricalTimeline {
  const createdAt = new Date(now.getTime() - seed.daysAgo * DAY_MS)
  const decidedAt = new Date(createdAt.getTime() + seed.decisionHours * HOUR_MS)
  const closedAt = new Date(decidedAt.getTime() + CLOSE_AFTER_DECISION_HOURS * HOUR_MS)
  return { createdAt, decidedAt, closedAt }
}

type TransitionStep = { toStatus: string; rejectionReasonCode?: string }

function decisionPath(seed: NordisHistoricalClaimSeed): TransitionStep[] {
  const base: TransitionStep[] = [{ toStatus: 'submitted' }, { toStatus: 'in_review' }]
  switch (seed.outcome) {
    case 'rejected_application_error':
      return [...base, { toStatus: 'rejected', rejectionReasonCode: NORDIS_REJECTION_REASON_APPLICATION_ERROR }, { toStatus: 'closed' }]
    case 'info_requested':
      return [...base, { toStatus: 'info_requested' }]
    default:
      return [...base, { toStatus: 'approved' }]
  }
}

function finalSqlStatus(seed: NordisHistoricalClaimSeed): 'resolved' | 'closed' | null {
  if (seed.outcome === 'resolved' || seed.outcome === 'approved') return 'resolved'
  if (seed.outcome === 'closed' || seed.outcome === 'info_requested') return 'closed'
  return null
}

async function backdateClaim(em: EntityManager, tenantId: string, claimId: string, seed: NordisHistoricalClaimSeed, timeline: HistoricalTimeline): Promise<void> {
  const connection = em.getConnection()
  const sqlStatus = finalSqlStatus(seed)
  const isClosed = sqlStatus === 'closed' || seed.outcome === 'rejected_application_error'
  await connection.execute(
    `update warranty_claims
        set status = coalesce(?::text, status),
            created_at = ?::timestamptz, submitted_at = ?::timestamptz,
            resolved_at = case when ?::boolean then ?::timestamptz else resolved_at end,
            closed_at = case when ?::boolean then ?::timestamptz else null end,
            updated_at = ?::timestamptz, sla_due_at = null, sla_paused_at = null, awaiting_staff_reply = false
      where id = ? and tenant_id = ?`,
    [
      sqlStatus,
      timeline.createdAt.toISOString(),
      timeline.createdAt.toISOString(),
      sqlStatus !== null,
      timeline.closedAt.toISOString(),
      isClosed,
      timeline.closedAt.toISOString(),
      (isClosed ? timeline.closedAt : timeline.decidedAt).toISOString(),
      claimId,
      tenantId,
    ],
  )
  await connection.execute(
    'update warranty_claim_lines set created_at = ?::timestamptz, updated_at = ?::timestamptz where claim_id = ? and tenant_id = ?',
    [timeline.createdAt.toISOString(), timeline.decidedAt.toISOString(), claimId, tenantId],
  )
  await connection.execute(
    `update warranty_claim_events
        set created_at = case
          when payload ->> 'to' in ('approved', 'rejected', 'info_requested') then ?::timestamptz
          when payload ->> 'to' in ('closed', 'resolved') then ?::timestamptz
          else ?::timestamptz end
      where claim_id = ? and tenant_id = ?`,
    [timeline.decidedAt.toISOString(), timeline.closedAt.toISOString(), timeline.createdAt.toISOString(), claimId, tenantId],
  )
  await connection.execute('delete from warranty_claim_sla_signals where claim_id = ? and tenant_id = ?', [claimId, tenantId])
}

async function seedHistoricalClaim(
  em: EntityManager,
  container: AppContainer,
  tenant: NordisTenantState,
  seed: NordisHistoricalClaimSeed,
  now: Date,
): Promise<boolean> {
  const existing = await findClaimByExternalRef(em, tenant.tenantId, seed.key)
  if (existing) return false
  const customerSeed = NORDIS_CUSTOMERS.find((entry) => entry.key === seed.customerKey)
  if (!customerSeed) throw new Error(`[internal] Unknown historical customer ${seed.customerKey}`)
  const customer = await findNordisCustomerScopeByEmail(em, tenant.tenantId, customerSeed.contact.email)
  const organizationId = customer?.organizationId ?? tenant.orgIds[customerSeed.orgKey as NordisOrgKey]
  const scope: NordisScope = { tenantId: tenant.tenantId, organizationId }
  const product = findNordisProduct(seed.sku)
  const creditAmount = product ? Math.round(product.unitPriceNet * seed.quantity * 100) / 100 : null
  const created = await runNordisCommand<Record<string, unknown>, { claimId: string }>(container, scope, 'warranty_claims.claim.create', {
    tenantId: tenant.tenantId,
    organizationId,
    claimType: 'warranty',
    channel: 'staff',
    priority: 'normal',
    customerId: customer?.customerId ?? null,
    customerName: customerSeed.displayName,
    contactEmail: customerSeed.contact.email,
    externalRef: seed.key,
    intakeMessageRef: `nordis-demo:${seed.key}`,
    reasonCode: 'warranty-defect',
    currencyCode: NORDIS_DEMO_CURRENCY,
    notes: seed.summary,
    lines: [
      {
        lineNo: 1,
        sku: seed.sku,
        productName: product?.title ?? seed.sku,
        lotNumber: seed.lotNumber,
        faultDescription: seed.summary,
        qtyClaimed: seed.quantity,
        ...(creditAmount !== null ? { creditAmount } : {}),
      },
    ],
  })
  for (const step of decisionPath(seed)) {
    await runNordisCommand(container, scope, 'warranty_claims.claim.transition', {
      id: created.claimId,
      toStatus: step.toStatus,
      ...(step.rejectionReasonCode ? { rejectionReasonCode: step.rejectionReasonCode } : {}),
    })
  }
  const timeline = buildHistoricalTimeline(seed, now)
  await backdateClaim(em, tenant.tenantId, created.claimId, seed, timeline)
  if (seed.goodwillPct !== null) {
    const goodwillProduct = findNordisProduct(GOODWILL_SKU)
    await writeGoodwillLedger(em, tenant.tenantId, buildGoodwillRecord({
      claimId: created.claimId,
      customerId: customer?.customerId ?? null,
      sku: GOODWILL_SKU,
      discountPct: seed.goodwillPct,
      validUntil: new Date(timeline.decidedAt.getTime() + GOODWILL_VALID_DAYS * DAY_MS).toISOString().slice(0, 10),
      quantity: seed.quantity,
      unitPriceNet: goodwillProduct?.unitPriceNet ?? 0,
      currency: NORDIS_DEMO_CURRENCY,
      grantedAt: timeline.decidedAt,
    }))
  }
  return true
}

export async function seedNordisHistory(params: {
  em: EntityManager
  container: AppContainer
  tenant: NordisTenantState
  log: SeedLogger
  now?: Date
}): Promise<number> {
  const now = params.now ?? new Date()
  let created = 0
  for (const seed of NORDIS_HISTORICAL_CLAIMS) {
    if (await seedHistoricalClaim(params.em.fork(), params.container, params.tenant, seed, now)) created += 1
  }
  params.log(`Historical claims: ${created} created, ${NORDIS_HISTORICAL_CLAIMS.length - created} already present`)
  return created
}
