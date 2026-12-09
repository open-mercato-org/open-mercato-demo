export type ProspectActionKind =
  | 'approve_draft'
  | 'log_sent'
  | 'resolve_connection'
  | 'follow_up'
  | 'resume'
  | 'next_step'

export type CompanyActionKind = ProspectActionKind | 'confirm_facts' | 'await_research'

export type ProspectActionInput = {
  id: string
  outreachState: string | null | undefined
  score: number | null | undefined
  nextAction: string | null | undefined
  outreach: unknown
}

export type OutreachSignal = {
  draftStatus: string | null
  pendingConnection: boolean
  followUpDueAt: string | null
}

export type CompanyPrimaryAction = { kind: CompanyActionKind; prospectId: string | null }

const PROSPECT_PRIORITY: readonly ProspectActionKind[] = [
  'approve_draft',
  'resume',
  'resolve_connection',
  'follow_up',
  'log_sent',
  'next_step',
]

export function readOutreachSignal(value: unknown): OutreachSignal {
  const record = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  return {
    draftStatus: typeof record.draftStatus === 'string' ? record.draftStatus : null,
    pendingConnection: record.pendingConnection === true,
    followUpDueAt: typeof record.followUpDueAt === 'string' ? record.followUpDueAt : null,
  }
}

export function resolveProspectAction(prospect: ProspectActionInput): ProspectActionKind {
  const signal = readOutreachSignal(prospect.outreach)
  if (signal.draftStatus === 'pending_approval') return 'approve_draft'
  if (prospect.outreachState === 'on_hold') return 'resume'
  if (signal.pendingConnection || prospect.outreachState === 'awaiting_connection') return 'resolve_connection'
  if (prospect.outreachState === 'follow_up_due' || signal.followUpDueAt) return 'follow_up'
  if (signal.draftStatus === 'approved') return 'log_sent'
  return 'next_step'
}

function actionRank(kind: ProspectActionKind): number {
  return PROSPECT_PRIORITY.indexOf(kind)
}

export function pickFocusProspect(prospects: ProspectActionInput[]): ProspectActionInput | null {
  let best: { prospect: ProspectActionInput; rank: number; score: number } | null = null
  for (const prospect of prospects) {
    const rank = actionRank(resolveProspectAction(prospect))
    const score = prospect.score ?? -1
    if (!best || rank < best.rank || (rank === best.rank && score > best.score)) {
      best = { prospect, rank, score }
    }
  }
  return best?.prospect ?? null
}

export function resolveCompanyPrimaryAction(input: {
  prospects: ProspectActionInput[]
  pendingFactCount: number
  awaitingResearch: boolean
}): CompanyPrimaryAction {
  const focus = pickFocusProspect(input.prospects)
  const focusAction = focus ? resolveProspectAction(focus) : null
  if (focus && focusAction === 'approve_draft') return { kind: 'approve_draft', prospectId: focus.id }
  if (input.pendingFactCount > 0) return { kind: 'confirm_facts', prospectId: null }
  if (focus && focusAction) return { kind: focusAction, prospectId: focus.id }
  if (input.awaitingResearch) return { kind: 'await_research', prospectId: null }
  return { kind: 'next_step', prospectId: null }
}
