"use client"

import * as React from 'react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { StatusBadge, type StatusBadgeVariant } from '@open-mercato/ui/primitives/status-badge'
import type { ProgressTone } from '@open-mercato/ui/primitives/progress'

const BAND_VARIANTS: Record<string, StatusBadgeVariant> = { hot: 'error', warm: 'warning', nurture: 'neutral' }
const BAND_TONES: Record<string, ProgressTone> = { hot: 'destructive', warm: 'warning', nurture: 'muted' }
const BAND_FALLBACKS: Record<string, string> = { hot: 'Hot', warm: 'Warm', nurture: 'Nurture' }

export function bandTone(band: string | null): ProgressTone {
  return band ? BAND_TONES[band] ?? 'accent' : 'accent'
}

export function BandChip({ band }: { band: string | null }) {
  const t = useT()
  if (!band) return null
  return (
    <StatusBadge variant={BAND_VARIANTS[band] ?? 'neutral'} dot>
      {t(`bizdev_agents.cockpit.band.${band}`, BAND_FALLBACKS[band] ?? band)}
    </StatusBadge>
  )
}
