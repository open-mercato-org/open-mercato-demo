export type ClaimClosurePlan =
  | { kind: 'already_closed' }
  | { kind: 'close' }
  | { kind: 'resolve_and_close'; disposition: 'replace' | 'credit' }
  | { kind: 'keep_open'; reason: 'waiting_for_customer' | 'in_review' | 'remedy_not_executed' | 'not_decided' }

export function planClaimClosure(params: {
  status: string | null
  replacementOrderId: string | null
  creditMemoId: string | null
}): ClaimClosurePlan {
  switch (params.status) {
    case 'closed':
    case 'cancelled':
      return { kind: 'already_closed' }
    case 'rejected':
    case 'resolved':
      return { kind: 'close' }
    case 'approved':
      if (params.replacementOrderId) return { kind: 'resolve_and_close', disposition: 'replace' }
      if (params.creditMemoId) return { kind: 'resolve_and_close', disposition: 'credit' }
      return { kind: 'keep_open', reason: 'remedy_not_executed' }
    case 'info_requested':
      return { kind: 'keep_open', reason: 'waiting_for_customer' }
    case 'in_review':
      return { kind: 'keep_open', reason: 'in_review' }
    default:
      return { kind: 'keep_open', reason: 'not_decided' }
  }
}
