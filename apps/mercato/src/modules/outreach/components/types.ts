import type { DraftSnapshot, TouchSnapshot } from '../lib/serialization'

export type LeafTraceDto = {
  field: string
  operator: string
  expected: unknown
  actual: unknown
  passed: boolean
}

export type DraftDto = DraftSnapshot & { createdAt: string; updatedAt: string }

export type TouchDto = TouchSnapshot & { updatedAt: string }

export type FactDto = {
  id: string
  customerCompanyId: string
  key: string
  value: string
  sourceUrl: string
  observedAt: string
  confidence: number | null
  status: string
}

export type HookDto = {
  id: string
  title: string
  status: string
  channels: string[]
  publishedFigures: Array<{ key: string; label?: string | null; value: string; unit?: string | null }>
  publishedCaseUrl: string | null
}

export type ProspectDto = {
  id: string
  customerPersonId: string
  customerCompanyId: string
  personName: string | null
  companyName: string | null
  ownerUserId: string | null
  operatorUserId: string | null
  nextAction: string | null
  band: string | null
  outreachState: string
  updatedAt: string | null
}

export type OutreachOverview = {
  prospect: ProspectDto
  suggestedChannel: string | null
  allowedChannels: string[]
  channelLimits: Record<string, { body: number; subject: number | null }>
  drafts: DraftDto[]
  touches: TouchDto[]
  facts: FactDto[]
  hooks: Record<string, HookDto>
  pendingConnectionTouchId: string | null
  followUpDueAt: string | null
  latestHold: { id: string; heldAt: string; resumedAt: string | null; unansweredCount: number } | null
  viewer: { userId: string; isOwner: boolean; isOperator: boolean; canResume: boolean }
}

export type ApiErrorBody = {
  error?: string
  code?: string
  details?: Record<string, unknown>
  fieldErrors?: Record<string, string>
}
