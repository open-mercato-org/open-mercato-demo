"use client"

import * as React from 'react'
import Link from 'next/link'
import { FolderKanban } from 'lucide-react'
import type { InjectionWidgetComponentProps } from '@open-mercato/shared/modules/widgets/injection'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { apiCall } from '@open-mercato/ui/backend/utils/apiCall'
import { ProgressSummary, ProjectStatusBadge } from '../../../components/badges'
import type { ListResponse, ProjectListItem } from '../../../components/types'

function readDealId(context: unknown): string | null {
  if (!context || typeof context !== 'object') return null
  const candidate = context as { resourceKind?: unknown; resourceId?: unknown; dealId?: unknown }
  if (candidate.resourceKind !== 'customers.deal') return null
  const id = typeof candidate.resourceId === 'string' && candidate.resourceId.trim()
    ? candidate.resourceId
    : typeof candidate.dealId === 'string' ? candidate.dealId : ''
  return id ? id : null
}

export default function DealProjectCardWidget({ context }: InjectionWidgetComponentProps<unknown, unknown>) {
  const t = useT()
  const dealId = readDealId(context)
  const [project, setProject] = React.useState<ProjectListItem | null>(null)

  React.useEffect(() => {
    if (!dealId) return
    let cancelled = false
    const query = new URLSearchParams({ dealId, page: '1', pageSize: '1' })
    apiCall<ListResponse<ProjectListItem>>(`/api/delivery_projects/projects?${query.toString()}`)
      .then((response) => {
        if (cancelled) return
        setProject(response.ok && response.result ? response.result.items?.[0] ?? null : null)
      })
      .catch(() => {
        if (!cancelled) setProject(null)
      })
    return () => {
      cancelled = true
    }
  }, [dealId])

  if (!dealId || !project) return null

  return (
    <div
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3"
      data-testid="deal-project-card"
    >
      <div className="flex min-w-0 items-center gap-3">
        <FolderKanban className="size-5 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0 space-y-1">
          <div className="text-xs text-muted-foreground">{t('delivery_projects.dealCard.title', 'Project')}</div>
          <div className="truncate text-sm font-medium">{project.name}</div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <ProjectStatusBadge status={project.status} />
        <ProgressSummary progress={project.progress} />
        <Link
          href={`/backend/delivery-projects/${project.id}`}
          className="text-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:shadow-focus"
        >
          {t('delivery_projects.dealCard.open', 'Open project')}
        </Link>
      </div>
    </div>
  )
}
