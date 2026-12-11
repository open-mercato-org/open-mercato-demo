"use client"

import * as React from 'react'
import { StatusBadge } from '@open-mercato/ui/primitives/status-badge'
import { Spinner } from '@open-mercato/ui/primitives/spinner'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { statusPresentation, type NordisStatusKind } from './labels'

type NordisStatusBadgeProps = {
  kind: NordisStatusKind
  value: string | null | undefined
  live?: boolean
  className?: string
}

export function NordisStatusBadge({ kind, value, live, className }: NordisStatusBadgeProps) {
  const t = useT()
  const { variant, label } = statusPresentation(kind, value)
  return (
    <span className="inline-flex" data-testid={`nordis-status-${kind}`} data-status={value ?? ''}>
      <StatusBadge variant={variant} dot={!live} className={className}>
        {live ? <Spinner size="sm" className="mr-1" /> : null}
        {t(label.key, label.fallback)}
      </StatusBadge>
    </span>
  )
}
