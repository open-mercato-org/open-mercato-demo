"use client"

import * as React from 'react'
import { StatusBadge } from '@open-mercato/ui/primitives/status-badge'
import { Spinner } from '@open-mercato/ui/primitives/spinner'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { statusPresentation, type SelenaStatusKind } from './labels'

type SelenaStatusBadgeProps = {
  kind: SelenaStatusKind
  value: string | null | undefined
  live?: boolean
  className?: string
}

export function SelenaStatusBadge({ kind, value, live, className }: SelenaStatusBadgeProps) {
  const t = useT()
  const { variant, label } = statusPresentation(kind, value)
  return (
    <span className="inline-flex" data-testid={`selena-status-${kind}`} data-status={value ?? ''}>
      <StatusBadge variant={variant} dot={!live} className={className}>
        {live ? <Spinner size="sm" className="mr-1" /> : null}
        {t(label.key, label.fallback)}
      </StatusBadge>
    </span>
  )
}
