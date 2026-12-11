"use client"

import * as React from 'react'
import { useLocale } from '@open-mercato/shared/lib/i18n/context'

export function useNordisFormatters() {
  const locale = useLocale()
  return React.useMemo(() => {
    const dateFormat = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' })
    const dateTimeFormat = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    const timeFormat = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    const relativeFormat = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
    const parse = (value: string | null | undefined): Date | null => {
      if (!value) return null
      const date = new Date(value)
      return Number.isNaN(date.getTime()) ? null : date
    }
    const formatDate = (value: string | null | undefined) => {
      const date = parse(value)
      return date ? dateFormat.format(date) : null
    }
    const formatDateTime = (value: string | null | undefined) => {
      const date = parse(value)
      return date ? dateTimeFormat.format(date) : null
    }
    const formatTime = (value: string | null | undefined) => {
      const date = parse(value)
      return date ? timeFormat.format(date) : null
    }
    const formatRelative = (value: string | null | undefined, now: number = Date.now()) => {
      const date = parse(value)
      if (!date) return null
      const seconds = Math.round((date.getTime() - now) / 1000)
      const abs = Math.abs(seconds)
      if (abs < 60) return relativeFormat.format(seconds, 'second')
      if (abs < 3600) return relativeFormat.format(Math.round(seconds / 60), 'minute')
      if (abs < 86400) return relativeFormat.format(Math.round(seconds / 3600), 'hour')
      return relativeFormat.format(Math.round(seconds / 86400), 'day')
    }
    const formatPercent = (value: number | null | undefined) =>
      value === null || value === undefined || !Number.isFinite(value) ? null : `${Math.round(value * 100)}%`
    return { formatDate, formatDateTime, formatTime, formatRelative, formatPercent }
  }, [locale])
}
