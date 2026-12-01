import {
  DEFAULT_CONFIDENCE_THRESHOLD,
  MAX_SEAT_RANK,
  TRIGGER_FACT_PREFIX,
  type ConnectionStrength,
  type FactStatus,
  type RecordOrigin,
  type SeatRole,
} from '../data/constants'
import { strengthRank } from './scorer'

export function resolveFactStatus(params: {
  origin: RecordOrigin
  confidence: number | null | undefined
  confidenceThreshold: number | null | undefined
}): FactStatus {
  if (params.origin === 'human') return 'confirmed'
  const threshold =
    typeof params.confidenceThreshold === 'number' && Number.isFinite(params.confidenceThreshold)
      ? params.confidenceThreshold
      : DEFAULT_CONFIDENCE_THRESHOLD
  const confidence = typeof params.confidence === 'number' && Number.isFinite(params.confidence) ? params.confidence : 0
  return confidence >= threshold ? 'confirmed' : 'likely'
}

export function isTriggerFactKey(key: string): boolean {
  return key.startsWith(TRIGGER_FACT_PREFIX)
}

export function seatRoleForRank(rank: number): SeatRole {
  return rank === 1 ? 'champion' : 'backup'
}

export function isValidSeatRank(rank: number): boolean {
  return Number.isInteger(rank) && rank >= 1 && rank <= MAX_SEAT_RANK
}

export type TakeOverDecision =
  | { allowed: true; mode: 'warmer' | 'manager' }
  | { allowed: false; reason: 'already_owner' | 'not_warmer' }

export function decideTakeOver(params: {
  callerUserId: string
  ownerUserId: string | null
  targetUserId?: string
  callerStrength: ConnectionStrength | null
  ownerStrength: ConnectionStrength | null
  canReassign: boolean
}): TakeOverDecision {
  const targetUserId = params.targetUserId ?? params.callerUserId
  if (params.ownerUserId && params.ownerUserId === targetUserId) {
    return { allowed: false, reason: 'already_owner' }
  }
  if (params.canReassign) return { allowed: true, mode: 'manager' }
  if (strengthRank(params.callerStrength) > strengthRank(params.ownerStrength)) {
    return { allowed: true, mode: 'warmer' }
  }
  return { allowed: false, reason: 'not_warmer' }
}

export function parseHeadcount(value: string | number | null | undefined): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? Math.round(value) : null
  if (typeof value !== 'string') return null
  const digits = value.replace(/[\s,._]/g, '')
  if (!/^\d+$/.test(digits)) return null
  const parsed = Number.parseInt(digits, 10)
  return Number.isFinite(parsed) ? parsed : null
}

export function normalizeDomain(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null
  let candidate = value.trim().toLowerCase()
  if (!candidate) return null
  candidate = candidate.replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
  candidate = candidate.split(/[/?#]/)[0] ?? ''
  candidate = candidate.replace(/:\d+$/, '').replace(/^www\./, '').replace(/\.$/, '')
  return candidate.length > 0 ? candidate : null
}

export function normalizeCompanyName(value: string | null | undefined): string {
  if (typeof value !== 'string') return ''
  return value.trim().replace(/\s+/g, ' ').toLowerCase()
}
