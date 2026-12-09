"use client"

import * as React from 'react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { StatusBadge, type StatusBadgeVariant } from '@open-mercato/ui/primitives/status-badge'
import { CircularProgress, Progress } from '@open-mercato/ui/primitives/progress'
import type { MilestoneProgressDto } from './types'

const PROJECT_STATUS_VARIANTS: Record<string, StatusBadgeVariant> = {
  planned: 'info',
  active: 'success',
  on_hold: 'warning',
  done: 'neutral',
  cancelled: 'error',
}

const MILESTONE_STATUS_VARIANTS: Record<string, StatusBadgeVariant> = {
  open: 'info',
  done: 'success',
  skipped: 'neutral',
}

export function ProjectStatusBadge({ status }: { status: string }) {
  const t = useT()
  return (
    <StatusBadge variant={PROJECT_STATUS_VARIANTS[status] ?? 'neutral'} dot>
      {t(`delivery_projects.status.${status}`, status)}
    </StatusBadge>
  )
}

export function MilestoneStatusBadge({ status, overdue }: { status: string; overdue?: boolean }) {
  const t = useT()
  if (overdue && status === 'open') {
    return (
      <StatusBadge variant="error" dot>
        {t('delivery_projects.milestoneStatus.overdue', 'Overdue')}
      </StatusBadge>
    )
  }
  return (
    <StatusBadge variant={MILESTONE_STATUS_VARIANTS[status] ?? 'neutral'} dot>
      {t(`delivery_projects.milestoneStatus.${status}`, status)}
    </StatusBadge>
  )
}

export function ProgressSummary({ progress }: { progress: MilestoneProgressDto | null | undefined }) {
  const t = useT()
  if (!progress || progress.total === 0) {
    return <span className="text-xs text-muted-foreground">{t('delivery_projects.progress.none', 'No milestones')}</span>
  }
  const closed = progress.done + progress.skipped
  return (
    <div className="flex min-w-0 items-center gap-2" aria-label={t('delivery_projects.progress.aria', '{closed} of {total} milestones closed', { closed, total: progress.total })}>
      <Progress value={closed} max={progress.total} size="md" tone={progress.allClosed ? 'success' : 'accent'} className="w-20" />
      <span className="text-xs text-muted-foreground">
        {t('delivery_projects.progress.label', '{closed}/{total}', { closed, total: progress.total })}
      </span>
    </div>
  )
}

export function ProgressRingSummary({ progress }: { progress: MilestoneProgressDto | null | undefined }) {
  const t = useT()
  if (!progress || progress.total === 0) {
    return <span className="text-xs text-muted-foreground">{t('delivery_projects.progress.none', 'No milestones')}</span>
  }
  const closed = progress.done + progress.skipped
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <CircularProgress
        value={closed}
        max={progress.total}
        size="sm"
        tone={progress.allClosed ? 'success' : 'accent'}
        ariaLabel={t('delivery_projects.progress.aria', '{closed} of {total} milestones closed', { closed, total: progress.total })}
      />
      <div className="min-w-0 leading-tight">
        <p className="text-sm font-medium">
          {t('delivery_projects.progress.ofTotal', '{closed} of {total}', { closed, total: progress.total })}
        </p>
        <p className="truncate text-xs text-muted-foreground">
          {progress.allClosed
            ? t('delivery_projects.progress.allClosed', 'All closed')
            : t('delivery_projects.progress.openCount', '{count} open', { count: progress.open })}
        </p>
      </div>
    </div>
  )
}

export function isMilestoneOverdue(dueDate: string | null, status: string, today: string): boolean {
  return status === 'open' && typeof dueDate === 'string' && dueDate < today
}

export function todayDateOnly(): string {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}
