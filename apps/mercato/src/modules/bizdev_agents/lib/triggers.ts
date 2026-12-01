import { resolveDraftChannel } from './drafting'

export type DraftTriggerSource = 'scored' | 'fact_confirmed' | 'manual'

export type DraftTriggerInput = {
  source: DraftTriggerSource
  isChampion: boolean
  outreachState: string | null
  hasActiveDraft: boolean
  draftRunning: boolean
  band: string | null
  nextAction: string | null
  lastDraftBand: string | null
  lastDraftNextAction: string | null
  lastDraftAttempted: boolean
}

export type DraftTriggerSkipReason =
  | 'not_champion'
  | 'outreach_not_active'
  | 'active_draft_exists'
  | 'draft_in_progress'
  | 'no_channel'
  | 'unchanged_score'

export type DraftTriggerDecision = { start: true } | { start: false; reason: DraftTriggerSkipReason }

export function decideDraftStart(input: DraftTriggerInput): DraftTriggerDecision {
  if (!input.isChampion) return { start: false, reason: 'not_champion' }
  if (input.outreachState !== 'active') return { start: false, reason: 'outreach_not_active' }
  if (input.hasActiveDraft) return { start: false, reason: 'active_draft_exists' }
  if (input.draftRunning) return { start: false, reason: 'draft_in_progress' }
  if (!resolveDraftChannel(input.nextAction)) return { start: false, reason: 'no_channel' }
  if (
    input.source === 'scored' &&
    input.lastDraftAttempted &&
    input.lastDraftBand === input.band &&
    input.lastDraftNextAction === input.nextAction
  ) {
    return { start: false, reason: 'unchanged_score' }
  }
  return { start: true }
}
