import type { ScoreBreakdown } from '../lib/scorer'

export type ListResponse<T> = {
  items: T[]
  total: number
  page?: number
  pageSize?: number
  totalPages?: number
}

export type WorkListProspectRow = {
  id: string
  kind: 'prospect'
  customerPersonId: string
  customerCompanyId: string
  strategyId: string
  personName: string | null
  companyName: string | null
  seatTitle: string | null
  seatRank: number | null
  seatRole: string | null
  ownerUserId: string | null
  operatorUserId: string | null
  warmthLevel: string | null
  fitScore: number | null
  warmthScore: number | null
  timingScore: number | null
  score: number | null
  band: string | null
  nextAction: string | null
  introUserId: string | null
  breakdown: ScoreBreakdown | null
  outreachState: string
  updatedAt: string | null
  [key: string]: unknown
}

export type WorkListFactRow = {
  id: string
  kind: 'fact'
  customerCompanyId: string
  companyName: string | null
  strategyId: string | null
  key: string
  value: string
  sourceUrl: string
  observedAt: string | null
  confidence: number | null
  status: string
  origin: string
  updatedAt: string | null
}

export type FactItem = {
  id: string
  customerCompanyId: string
  strategyId: string | null
  key: string
  value: string
  sourceUrl: string
  observedAt: string | null
  confidence: number | null
  status: string
  origin: string
  confirmedAt: string | null
  rejectedReason: string | null
  updatedAt: string | null
}

export type SeatItem = {
  id: string
  customerCompanyId: string
  strategyId: string
  customerPersonId: string
  rank: number
  role: string
  seatTitle: string
  rationale: string | null
  sourceUrl: string | null
  origin: string
  personName: string | null
  personProfileUrl: string | null
  updatedAt: string | null
}

export type ProspectItem = {
  id: string
  customerPersonId: string
  customerCompanyId: string
  strategyId: string
  strategyVersionId: string | null
  ownerUserId: string | null
  operatorUserId: string | null
  warmthLevel: string | null
  fitScore: number | null
  warmthScore: number | null
  timingScore: number | null
  weightedScore: number | null
  band: string | null
  nextAction: string | null
  introUserId: string | null
  breakdown: ScoreBreakdown | null
  outreachState: string
  scoredAt: string | null
  updatedAt: string | null
  _outreach?: unknown
}

export type ProfileItem = {
  id: string
  customerCompanyId: string
  strategyId: string
  source: string
  discoveryReason: string | null
  researchStatus: string
  companyName: string | null
  domain: string | null
  createdAt: string | null
  updatedAt: string | null
}

export type ConnectionItem = {
  id: string
  userId: string
  customerPersonId: string | null
  fullName: string | null
  companyName: string | null
  strength: string
  source: string
  updatedAt: string | null
}

export type TeamMember = { id: string; name: string | null; email: string | null; isOperator: boolean }

export type StrategyOption = { id: string; name: string }
