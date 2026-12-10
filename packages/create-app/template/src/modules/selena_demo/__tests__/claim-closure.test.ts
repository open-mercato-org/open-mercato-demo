import { planClaimClosure } from '../lib/claimClosure'

const none = { replacementOrderId: null, creditMemoId: null }

describe('planClaimClosure', () => {
  it('closes rejected and resolved claims', () => {
    expect(planClaimClosure({ status: 'rejected', ...none })).toEqual({ kind: 'close' })
    expect(planClaimClosure({ status: 'resolved', ...none })).toEqual({ kind: 'close' })
  })

  it('resolves and closes approved claims only once a remedy was executed', () => {
    expect(planClaimClosure({ status: 'approved', replacementOrderId: 'o1', creditMemoId: null })).toEqual({ kind: 'resolve_and_close', disposition: 'replace' })
    expect(planClaimClosure({ status: 'approved', replacementOrderId: null, creditMemoId: 'c1' })).toEqual({ kind: 'resolve_and_close', disposition: 'credit' })
    expect(planClaimClosure({ status: 'approved', ...none })).toEqual({ kind: 'keep_open', reason: 'remedy_not_executed' })
  })

  it('keeps claims open while someone still has to act', () => {
    expect(planClaimClosure({ status: 'info_requested', ...none })).toEqual({ kind: 'keep_open', reason: 'waiting_for_customer' })
    expect(planClaimClosure({ status: 'in_review', ...none })).toEqual({ kind: 'keep_open', reason: 'in_review' })
    expect(planClaimClosure({ status: 'submitted', ...none })).toEqual({ kind: 'keep_open', reason: 'not_decided' })
  })

  it('treats closed and cancelled claims as done', () => {
    expect(planClaimClosure({ status: 'closed', ...none })).toEqual({ kind: 'already_closed' })
    expect(planClaimClosure({ status: 'cancelled', ...none })).toEqual({ kind: 'already_closed' })
  })
})
