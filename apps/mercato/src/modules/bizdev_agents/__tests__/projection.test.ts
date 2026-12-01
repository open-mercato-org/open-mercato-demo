import { computeNextState, summarizeMatchReason, type PipelineRunState } from '../lib/projection'
import { chipFor } from '../data/enrichers'

const NOW = new Date('2026-11-30T10:00:00Z')
const LATER = new Date('2026-11-30T10:05:00Z')

describe('pipeline projection updates', () => {
  it('starts, runs and finishes a process', () => {
    const queued = computeNextState(null, { process: 'research', step: 'researching', status: 'queued' }, NOW)
    expect(queued).toEqual(expect.objectContaining({ status: 'queued', startedAt: NOW, finishedAt: null, errorMessage: null }))
    const running = computeNextState(queued, { process: 'research', step: 'researching', status: 'running' }, LATER)
    expect(running.startedAt).toEqual(NOW)
    const done = computeNextState(running, { process: 'research', step: 'researched', status: 'done' }, LATER)
    expect(done).toEqual(expect.objectContaining({ status: 'done', lastStep: 'researched', finishedAt: LATER, startedAt: NOW }))
  })

  it('keeps the error message only for failures and clears it on the next run', () => {
    const failed = computeNextState(null, { process: 'draft', step: 'draft_failed', status: 'draft_failed', errorMessage: 'Draft failed: 45%' }, NOW)
    expect(failed.errorMessage).toBe('Draft failed: 45%')
    const retried = computeNextState(failed, { process: 'draft', step: 'matching', status: 'queued' }, LATER)
    expect(retried.errorMessage).toBeNull()
  })

  it('remembers the band and next action of the last draft attempt across runs', () => {
    const noHook = computeNextState(null, { process: 'draft', step: 'no_hook', status: 'no_hook', lastDraftBand: 'hot', lastDraftNextAction: 'connect' }, NOW)
    const rerun: PipelineRunState = computeNextState(noHook, { process: 'draft', step: 'matching', status: 'running' }, LATER)
    expect(rerun.lastDraftBand).toBe('hot')
    expect(rerun.lastDraftNextAction).toBe('connect')
  })

  it('truncates very long errors', () => {
    const failed = computeNextState(null, { process: 'research', step: 'researching', status: 'failed', errorMessage: 'x'.repeat(5000) }, NOW)
    expect(failed.errorMessage?.length).toBe(2000)
  })

  it('summarises a matched hook and a no-hook rejection', () => {
    const matched = summarizeMatchReason({
      hook: { id: 'h1', title: 'Dispatch automation' },
      reason: { useWhen: [{ field: 'company.industry', operator: 'in', expected: ['logistics'], passed: true }], dontUseWhen: [] },
      closestRejection: null,
    })
    expect(matched).toEqual({ hookId: 'h1', hookTitle: 'Dispatch automation', summary: 'company.industry in ["logistics"] ✓', failedOn: null })
    const none = summarizeMatchReason({
      hook: null,
      reason: { useWhen: [], dontUseWhen: [] },
      closestRejection: {
        hookId: 'h2',
        title: 'Customs extraction',
        failedOn: 'use_when',
        trace: [{ field: 'company.country', operator: '=', expected: 'PL', passed: false }],
      },
    })
    expect(none.hookId).toBe('h2')
    expect(none.summary).toContain('company.country = "PL"')
  })
})

describe('work-list chips', () => {
  const run = (patch: Record<string, unknown>) =>
    ({ status: 'done', lastStep: 'x', errorMessage: null, matchReason: null, lastProcess: 'draft', ...patch }) as never

  it('shows Researching while the company research runs', () => {
    expect(chipFor(null, run({ lastProcess: 'research', status: 'running' })).chip).toBe('researching')
  })

  it('shows No hook fits and Draft failed with Retry', () => {
    const noHook = chipFor(run({ status: 'no_hook', matchReason: { summary: 'country ✗' } }), null)
    expect(noHook).toEqual(expect.objectContaining({ chip: 'no_hook', message: 'country ✗', canRetry: true, retryProcess: 'draft' }))
    const failed = chipFor(run({ status: 'draft_failed', errorMessage: 'Draft failed: 45%' }), null)
    expect(failed).toEqual(expect.objectContaining({ chip: 'draft_failed', canRetry: true }))
  })

  it('shows nothing for a finished draft', () => {
    expect(chipFor(run({ status: 'done' }), run({ lastProcess: 'research', status: 'done' })).chip).toBeNull()
  })
})
