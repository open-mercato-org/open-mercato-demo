"use client"

import * as React from 'react'
import { useLocale } from '@open-mercato/shared/lib/i18n/context'

export function parseDateOnly(value: string | null): Date | null {
  if (!value) return null
  const date = new Date(`${value.slice(0, 10)}T00:00:00`)
  return Number.isNaN(date.getTime()) ? null : date
}

export function useDateFormatters() {
  const locale = useLocale()
  return React.useMemo(() => {
    const dateFormat = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', year: 'numeric' })
    const relativeFormat = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
    const formatDate = (value: string | null): string | null => {
      const date = parseDateOnly(value)
      return date ? dateFormat.format(date) : null
    }
    const formatTimestamp = (value: string | null): string | null => {
      if (!value) return null
      const date = new Date(value)
      return Number.isNaN(date.getTime()) ? null : dateFormat.format(date)
    }
    const formatRelative = (value: string | null, today: string): string | null => {
      const date = parseDateOnly(value)
      const base = parseDateOnly(today)
      if (!date || !base) return null
      const days = Math.round((date.getTime() - base.getTime()) / 86_400_000)
      return relativeFormat.format(days, 'day')
    }
    return { formatDate, formatTimestamp, formatRelative }
  }, [locale])
}
