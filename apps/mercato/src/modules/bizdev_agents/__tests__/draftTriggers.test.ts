import { decideDraftStart, type DraftTriggerInput } from '../lib/triggers'

const base: DraftTriggerInput = {
  source: 'scored',
  isChampion: true,
  outreachState: 'active',
  hasActiveDraft: false,
  draftRunning: false,
  band: 'hot',
  nextAction: 'connect',
  lastDraftBand: null,
  lastDraftNextAction: null,
  lastDraftAttempted: false,
}

describe('draft trigger conditions', () => {
  it('starts for the champion with no active draft on first scoring', () => {
    expect(decideDraftStart(base)).toEqual({ start: true })
  })

  it('only drafts for the champion', () => {
    expect(decideDraftStart({ ...base, isChampion: false })).toEqual({ start: false, reason: 'not_champion' })
  })

  it('never drafts while a draft is pending or approved, or a draft run is in flight', () => {
    expect(decideDraftStart({ ...base, hasActiveDraft: true })).toEqual({ start: false, reason: 'active_draft_exists' })
    expect(decideDraftStart({ ...base, draftRunning: true })).toEqual({ start: false, reason: 'draft_in_progress' })
  })

  it('needs outreach to be active and a draftable next action', () => {
    expect(decideDraftStart({ ...base, outreachState: 'awaiting_connection' })).toEqual({ start: false, reason: 'outreach_not_active' })
    expect(decideDraftStart({ ...base, nextAction: 'none' })).toEqual({ start: false, reason: 'no_channel' })
  })

  it('does not re-draft when a re-score leaves band and next action unchanged', () => {
    const unchanged = { ...base, lastDraftAttempted: true, lastDraftBand: 'hot', lastDraftNextAction: 'connect' }
    expect(decideDraftStart(unchanged)).toEqual({ start: false, reason: 'unchanged_score' })
    expect(decideDraftStart({ ...unchanged, band: 'warm' })).toEqual({ start: true })
    expect(decideDraftStart({ ...unchanged, nextAction: 'dm' })).toEqual({ start: true })
  })

  it('re-matches on a confirmed fact even when the score did not change', () => {
    const unchanged = { ...base, source: 'fact_confirmed' as const, lastDraftAttempted: true, lastDraftBand: 'hot', lastDraftNextAction: 'connect' }
    expect(decideDraftStart(unchanged)).toEqual({ start: true })
  })
})
