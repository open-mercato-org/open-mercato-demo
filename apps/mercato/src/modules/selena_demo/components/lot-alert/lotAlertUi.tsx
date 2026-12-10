"use client"

import * as React from 'react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { countryFlag } from '../../lib/flags'
import { humanizeKey } from '../labels'

export type Translate = ReturnType<typeof useT>

export function alertBadgeValue(status: string): string {
  return status
}

export function claimCountLabel(t: Translate, count: number): string {
  return count === 1
    ? t('selena_demo.lotAlerts.claimCountOne', '1 claim')
    : t('selena_demo.lotAlerts.claimCountMany', '{count} claims', { count })
}

const ROLE_FALLBACKS: Record<string, string> = {
  quality_manager: 'Quality manager',
  lab: 'Lab',
  laboratory: 'Lab',
  technical_advisor: 'Technical advisor',
}

export function roleLabel(t: Translate, role: string): string {
  const key = role.trim().toLowerCase()
  return t(`selena_demo.lotAlert.roles.${key}`, ROLE_FALLBACKS[key] ?? humanizeKey(key))
}

export function CountryChip({ country, count }: { country: string; count?: number }) {
  const t = useT()
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/40 px-2.5 py-0.5 text-xs font-medium"
      data-testid="selena-lot-alert-country"
    >
      <span aria-hidden>{countryFlag(country)}</span>
      <span>{country}</span>
      {count !== undefined ? <span className="text-muted-foreground">{`· ${claimCountLabel(t, count)}`}</span> : null}
    </span>
  )
}
