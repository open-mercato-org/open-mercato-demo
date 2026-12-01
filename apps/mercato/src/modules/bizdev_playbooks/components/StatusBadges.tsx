"use client"

import * as React from 'react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { StatusBadge, type StatusBadgeVariant } from '@open-mercato/ui/primitives/status-badge'

const STRATEGY_VARIANTS: Record<string, StatusBadgeVariant> = {
  active: 'success',
  archived: 'neutral',
}

const VERSION_VARIANTS: Record<string, StatusBadgeVariant> = {
  draft: 'warning',
  published: 'success',
  superseded: 'neutral',
}

const HOOK_VARIANTS: Record<string, StatusBadgeVariant> = {
  draft: 'warning',
  live: 'success',
  retired: 'neutral',
}

export function StrategyStatusBadge({ status }: { status: string }) {
  const t = useT()
  return (
    <StatusBadge variant={STRATEGY_VARIANTS[status] ?? 'neutral'} dot>
      {t(`bizdev_playbooks.strategyStatus.${status}`, status)}
    </StatusBadge>
  )
}

export function VersionStatusBadge({ status }: { status: string }) {
  const t = useT()
  return (
    <StatusBadge variant={VERSION_VARIANTS[status] ?? 'neutral'} dot>
      {t(`bizdev_playbooks.versionStatus.${status}`, status)}
    </StatusBadge>
  )
}

export function HookStatusBadge({ status }: { status: string }) {
  const t = useT()
  return (
    <StatusBadge variant={HOOK_VARIANTS[status] ?? 'neutral'} dot>
      {t(`bizdev_playbooks.hookStatus.${status}`, status)}
    </StatusBadge>
  )
}
