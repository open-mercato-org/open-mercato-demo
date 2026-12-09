"use client"

import * as React from 'react'
import { Loader2 } from 'lucide-react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { StatusBadge, type StatusBadgeVariant } from '@open-mercato/ui/primitives/status-badge'

const BAND_VARIANTS: Record<string, StatusBadgeVariant> = { hot: 'error', warm: 'warning', nurture: 'neutral' }
const FACT_VARIANTS: Record<string, StatusBadgeVariant> = { confirmed: 'success', likely: 'warning', rejected: 'neutral' }
const RESEARCH_VARIANTS: Record<string, StatusBadgeVariant> = {
  pending: 'neutral',
  researching: 'info',
  researched: 'success',
  failed: 'error',
}
const RESEARCH_FALLBACKS: Record<string, string> = {
  pending: 'Pending',
  researching: 'Researching…',
  researched: 'Researched',
  failed: 'Failed',
}
const STATE_VARIANTS: Record<string, StatusBadgeVariant> = {
  active: 'info',
  awaiting_connection: 'warning',
  follow_up_due: 'warning',
  on_hold: 'neutral',
  converted: 'success',
}

export function BandChip({ band }: { band: string | null | undefined }) {
  const t = useT()
  if (!band) return <span className="text-muted-foreground">{t('prospects.band.unscored', 'Not scored')}</span>
  return (
    <StatusBadge variant={BAND_VARIANTS[band] ?? 'neutral'} dot>
      {t(`prospects.band.${band}`, band)}
    </StatusBadge>
  )
}

export function ResearchStatusChip({ status }: { status: string | null | undefined }) {
  const t = useT()
  const value = status ?? 'pending'
  const label = t(`prospects.companies.research.${value}`, RESEARCH_FALLBACKS[value] ?? value)
  return (
    <StatusBadge variant={RESEARCH_VARIANTS[value] ?? 'neutral'} dot={value !== 'researching'} className={value === 'researching' ? 'animate-pulse gap-1.5' : undefined}>
      {value === 'researching' ? <Loader2 className="size-3 animate-spin" aria-hidden /> : null}
      <span data-testid={`prospects-research-status-${value}`}>{label}</span>
    </StatusBadge>
  )
}

export function FactStatusChip({ status }: { status: string }) {
  const t = useT()
  return (
    <StatusBadge variant={FACT_VARIANTS[status] ?? 'neutral'} dot>
      {t(`prospects.factStatus.${status}`, status)}
    </StatusBadge>
  )
}

export function OutreachStateChip({ state }: { state: string | null | undefined }) {
  const t = useT()
  if (!state) return null
  return (
    <StatusBadge variant={STATE_VARIANTS[state] ?? 'neutral'}>
      {t(`prospects.outreachState.${state}`, state)}
    </StatusBadge>
  )
}

export function NextActionLabel({ action, introName }: { action: string | null | undefined; introName?: string | null }) {
  const t = useT()
  if (!action) return <span className="text-muted-foreground">—</span>
  if (action === 'ask_for_intro' && introName) {
    return <span>{t('prospects.nextAction.ask_for_intro_named', 'Ask {name} for an intro', { name: introName })}</span>
  }
  return <span>{t(`prospects.nextAction.${action}`, action)}</span>
}
