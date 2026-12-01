import type { DraftChannel, DraftOrigin, DraftStatus, SupersededReason, TouchAction, TouchChannel, TouchOutcome } from '../data/constants'
import type { FigureUsed, HookMatchReason, OutreachDraft, OutreachTouch } from '../data/entities'

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

export type DraftSnapshot = {
  id: string
  tenantId: string
  organizationId: string
  prospectId: string
  customerPersonId: string
  hookId: string
  hookTitle: string | null
  hookMatchReason: HookMatchReason | null
  channel: DraftChannel
  subject: string | null
  body: string
  originalBody: string | null
  charCount: number
  status: DraftStatus
  factsUsed: string[]
  figuresUsed: FigureUsed[]
  origin: DraftOrigin
  agentRunId: string | null
  edited: boolean
  createdByUserId: string | null
  approvedByUserId: string | null
  approvedAt: string | null
  supersededReason: SupersededReason | null
}

export function serializeDraft(draft: OutreachDraft): DraftSnapshot {
  return {
    id: draft.id,
    tenantId: draft.tenantId,
    organizationId: draft.organizationId,
    prospectId: draft.prospectId,
    customerPersonId: draft.customerPersonId,
    hookId: draft.hookId,
    hookTitle: draft.hookTitle ?? null,
    hookMatchReason: draft.hookMatchReason ?? null,
    channel: draft.channel,
    subject: draft.subject ?? null,
    body: draft.body,
    originalBody: draft.originalBody ?? null,
    charCount: draft.charCount,
    status: draft.status,
    factsUsed: [...(draft.factsUsed ?? [])],
    figuresUsed: (draft.figuresUsed ?? []).map((figure) => ({ ...figure })),
    origin: draft.origin,
    agentRunId: draft.agentRunId ?? null,
    edited: draft.edited,
    createdByUserId: draft.createdByUserId ?? null,
    approvedByUserId: draft.approvedByUserId ?? null,
    approvedAt: toIso(draft.approvedAt),
    supersededReason: draft.supersededReason ?? null,
  }
}

export type TouchSnapshot = {
  id: string
  tenantId: string
  organizationId: string
  prospectId: string
  customerPersonId: string
  customerCompanyId: string | null
  draftId: string | null
  channel: TouchChannel
  action: TouchAction
  outcome: TouchOutcome
  outcomeAt: string | null
  senderUserId: string
  ownerUserId: string | null
  occurredAt: string
  text: string | null
  note: string | null
  followUpDueAt: string | null
  customerInteractionId: string | null
}

export function serializeTouch(touch: OutreachTouch): TouchSnapshot {
  return {
    id: touch.id,
    tenantId: touch.tenantId,
    organizationId: touch.organizationId,
    prospectId: touch.prospectId,
    customerPersonId: touch.customerPersonId,
    customerCompanyId: touch.customerCompanyId ?? null,
    draftId: touch.draftId ?? null,
    channel: touch.channel,
    action: touch.action,
    outcome: touch.outcome,
    outcomeAt: toIso(touch.outcomeAt),
    senderUserId: touch.senderUserId,
    ownerUserId: touch.ownerUserId ?? null,
    occurredAt: toIso(touch.occurredAt) ?? new Date(0).toISOString(),
    text: touch.text ?? null,
    note: touch.note ?? null,
    followUpDueAt: toIso(touch.followUpDueAt),
    customerInteractionId: touch.customerInteractionId ?? null,
  }
}
