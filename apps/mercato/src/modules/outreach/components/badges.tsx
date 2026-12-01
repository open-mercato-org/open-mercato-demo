"use client"

import { useT } from '@open-mercato/shared/lib/i18n/context'
import { StatusBadge, type StatusBadgeVariant } from '@open-mercato/ui/primitives/status-badge'

const STATE_VARIANTS: Record<string, StatusBadgeVariant> = {
  active: 'info',
  awaiting_connection: 'warning',
  follow_up_due: 'warning',
  on_hold: 'error',
  converted: 'success',
}

const DRAFT_VARIANTS: Record<string, StatusBadgeVariant> = {
  pending_approval: 'warning',
  approved: 'success',
  sent: 'info',
  discarded: 'neutral',
  superseded: 'neutral',
}

const OUTCOME_VARIANTS: Record<string, StatusBadgeVariant> = {
  pending: 'warning',
  accepted: 'success',
  replied: 'success',
  call_booked: 'success',
  no_reply: 'neutral',
  declined: 'error',
  bounced: 'error',
}

export function OutreachStateBadge({ state }: { state: string | null | undefined }) {
  const t = useT()
  if (!state) return null
  return (
    <span data-testid="outreach-state-badge" data-state={state}>
      <StatusBadge variant={STATE_VARIANTS[state] ?? 'neutral'} dot>
        {t(`outreach.state.${state}`, state)}
      </StatusBadge>
    </span>
  )
}

export function DraftStatusBadge({ status }: { status: string | null | undefined }) {
  const t = useT()
  if (!status) return null
  return (
    <span data-testid="outreach-draft-status" data-status={status}>
      <StatusBadge variant={DRAFT_VARIANTS[status] ?? 'neutral'} dot>
        {t(`outreach.draftStatus.${status}`, status)}
      </StatusBadge>
    </span>
  )
}

export function TouchOutcomeBadge({ outcome }: { outcome: string }) {
  const t = useT()
  return (
    <StatusBadge variant={OUTCOME_VARIANTS[outcome] ?? 'neutral'}>
      {t(`outreach.touch.outcome.${outcome}`, outcome)}
    </StatusBadge>
  )
}
