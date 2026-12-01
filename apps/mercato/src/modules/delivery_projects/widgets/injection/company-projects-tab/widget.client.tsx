"use client"

import * as React from 'react'
import Link from 'next/link'
import { FolderKanban } from 'lucide-react'
import type { InjectionWidgetComponentProps } from '@open-mercato/shared/modules/widgets/injection'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { apiCall } from '@open-mercato/ui/backend/utils/apiCall'
import { ErrorMessage, LoadingMessage } from '@open-mercato/ui/backend/detail'
import { EmptyState } from '@open-mercato/ui/primitives/empty-state'
import { ProgressSummary, ProjectStatusBadge } from '../../../components/badges'
import type { ListResponse, ProjectListItem } from '../../../components/types'

function readCompanyId(context: unknown): string | null {
  if (!context || typeof context !== 'object') return null
  const candidate = context as { resourceKind?: unknown; resourceId?: unknown; companyId?: unknown }
  if (candidate.resourceKind !== 'customers.company') return null
  if (typeof candidate.companyId === 'string' && candidate.companyId.trim()) return candidate.companyId
  return typeof candidate.resourceId === 'string' && candidate.resourceId.trim() ? candidate.resourceId : null
}

export default function CompanyProjectsTabWidget({ context }: InjectionWidgetComponentProps<unknown, unknown>) {
  const t = useT()
  const companyId = readCompanyId(context)
  const [items, setItems] = React.useState<ProjectListItem[]>([])
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  React.useEffect(() => {
    if (!companyId) return
    let cancelled = false
    setLoading(true)
    setError(null)
    const query = new URLSearchParams({ customerCompanyId: companyId, page: '1', pageSize: '50', sortField: 'updatedAt', sortDir: 'desc' })
    apiCall<ListResponse<ProjectListItem>>(`/api/delivery_projects/projects?${query.toString()}`)
      .then((response) => {
        if (cancelled) return
        if (response.ok && response.result) {
          setItems(Array.isArray(response.result.items) ? response.result.items : [])
          return
        }
        if (response.status === 403) {
          setItems([])
          return
        }
        setError(t('delivery_projects.companyTab.error', 'Failed to load projects.'))
      })
      .catch(() => {
        if (!cancelled) setError(t('delivery_projects.companyTab.error', 'Failed to load projects.'))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [companyId, t])

  if (!companyId) return null
  if (loading) return <LoadingMessage label={t('delivery_projects.companyTab.loading', 'Loading projects…')} />
  if (error) return <ErrorMessage label={error} />
  if (items.length === 0) {
    return (
      <EmptyState
        size="sm"
        variant="subtle"
        icon={<FolderKanban className="size-5" aria-hidden />}
        title={t('delivery_projects.companyTab.empty.title', 'No projects for this company')}
        description={t('delivery_projects.companyTab.empty.description', 'A project is created when a BizDev deal with this company is won.')}
        className="border border-dashed border-border"
      />
    )
  }

  return (
    <ul className="space-y-2" data-testid="company-projects-tab" aria-label={t('delivery_projects.companyTab.listLabel', 'Company projects')}>
      {items.map((item) => (
        <li key={item.id} className="rounded-md border border-border bg-card px-3 py-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <Link
                href={`/backend/delivery-projects/${item.id}`}
                className="text-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:shadow-focus"
              >
                {item.name}
              </Link>
              <div className="text-xs text-muted-foreground">
                {t('delivery_projects.companyTab.started', 'Start {date}', { date: item.startDate ?? '—' })}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <ProjectStatusBadge status={item.status} />
              <ProgressSummary progress={item.progress} />
            </div>
          </div>
        </li>
      ))}
    </ul>
  )
}
