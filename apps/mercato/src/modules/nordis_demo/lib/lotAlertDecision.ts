import { LOT_ALERT_DECISION_KEYS, type LotAlertDecisionKey, type NordisLotAlertView } from '../data/validators'

export type LotAlertDecisionDraft = Partial<Record<LotAlertDecisionKey, 'approve' | 'reject'>>

export function isDraftComplete(draft: LotAlertDecisionDraft): draft is Record<LotAlertDecisionKey, 'approve' | 'reject'> {
  return LOT_ALERT_DECISION_KEYS.every((key) => draft[key] === 'approve' || draft[key] === 'reject')
}

export function isTaskInAnotherOrganization(view: NordisLotAlertView): boolean {
  const taskOrg = view.pendingTaskOrganization?.id ?? null
  const viewerOrg = view.viewerOrganizationId ?? null
  return !!taskOrg && !!viewerOrg && taskOrg !== viewerOrg
}

export function isLotOnHoldEverywhere(view: NordisLotAlertView): boolean {
  return view.lotStatuses.length > 0 && view.lotStatuses.every((entry) => entry.status === 'hold')
}

