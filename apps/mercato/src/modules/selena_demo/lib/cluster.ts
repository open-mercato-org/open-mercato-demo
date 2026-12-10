import type { SelenaDemoSettings, SelenaLotAlertRecord } from '../data/validators'
import { SELENA_REJECTION_REASON_APPLICATION_ERROR } from './constants'

export type ClusterClaim = {
  claimId: string
  lotNumber: string
  createdAt: Date
  country: string | null
  status: string
  rejectionReasonCode: string | null
}

export type ClusterSettings = Pick<SelenaDemoSettings, 'clusterMinClaims' | 'clusterWindowDays' | 'clusterMinCountries'>

export type LotCluster = {
  lotNumber: string
  hit: boolean
  claimIds: string[]
  countries: string[]
}

export type ClusterAction =
  | { kind: 'none'; reason: 'below_threshold' | 'already_attached' | 'alert_decided' | 'claim_not_eligible' }
  | { kind: 'attach'; record: SelenaLotAlertRecord }
  | { kind: 'create'; record: SelenaLotAlertRecord }

const DAY_MS = 24 * 60 * 60 * 1000

const EXCLUDED_CLUSTER_STATUSES = new Set(['rejected', 'cancelled', 'draft'])

export function isExcludedFromCluster(claim: Pick<ClusterClaim, 'status' | 'rejectionReasonCode'>): boolean {
  return EXCLUDED_CLUSTER_STATUSES.has(claim.status) || claim.rejectionReasonCode === SELENA_REJECTION_REASON_APPLICATION_ERROR
}

export function normalizeLotNumber(value: string): string {
  return value.trim().toUpperCase()
}

export function detectLotCluster(
  claims: readonly ClusterClaim[],
  lotNumber: string,
  settings: ClusterSettings,
  now: Date,
): LotCluster {
  const lot = normalizeLotNumber(lotNumber)
  const windowStart = now.getTime() - settings.clusterWindowDays * DAY_MS
  const eligible = claims.filter((claim) => (
    normalizeLotNumber(claim.lotNumber) === lot &&
    !isExcludedFromCluster(claim) &&
    claim.createdAt.getTime() >= windowStart &&
    claim.createdAt.getTime() <= now.getTime()
  ))
  const claimIds = Array.from(new Set(eligible.map((claim) => claim.claimId)))
  const countries = Array.from(
    new Set(eligible.map((claim) => claim.country?.trim().toUpperCase()).filter((country): country is string => !!country)),
  ).sort()
  return {
    lotNumber: lot,
    hit: claimIds.length >= settings.clusterMinClaims && countries.length >= settings.clusterMinCountries,
    claimIds,
    countries,
  }
}

export function decideClusterAction(params: {
  cluster: LotCluster
  existing: SelenaLotAlertRecord | null
  claimId: string
  newAlertId: string
  now: Date
}): ClusterAction {
  const { cluster, existing, claimId } = params
  if (existing && existing.status === 'decided') return { kind: 'none', reason: 'alert_decided' }
  if (existing) {
    if (!cluster.claimIds.includes(claimId)) return { kind: 'none', reason: 'claim_not_eligible' }
    if (existing.claimIds.includes(claimId)) return { kind: 'none', reason: 'already_attached' }
    const countries = Array.from(new Set([...existing.countries, ...cluster.countries])).sort()
    return { kind: 'attach', record: { ...existing, claimIds: [...existing.claimIds, claimId], countries } }
  }
  if (!cluster.hit) return { kind: 'none', reason: 'below_threshold' }
  return {
    kind: 'create',
    record: {
      alertId: params.newAlertId,
      lotNumber: cluster.lotNumber,
      status: 'active',
      claimIds: cluster.claimIds,
      countries: cluster.countries,
      detectedAt: params.now.toISOString(),
      decidedAt: null,
      workflowInstanceId: null,
      decisions: null,
      decidedBy: null,
    },
  }
}
