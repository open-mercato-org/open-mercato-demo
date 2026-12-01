"use client"

import * as React from 'react'
import { Send } from 'lucide-react'
import type { InjectionWidgetComponentProps } from '@open-mercato/shared/modules/widgets/injection'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { apiCall } from '@open-mercato/ui/backend/utils/apiCall'
import { ErrorMessage, LoadingMessage } from '@open-mercato/ui/backend/detail'
import { EmptyState } from '@open-mercato/ui/primitives/empty-state'
import { Button } from '@open-mercato/ui/primitives/button'
import { OutreachWorkspace } from '../../../components/OutreachWorkspace'
import { OutreachStateBadge } from '../../../components/badges'

type ProspectRow = { id: string; strategyId?: string | null; outreachState?: string | null; band?: string | null }
type ProspectListResponse = { items?: ProspectRow[] }

function readPersonId(context: unknown): string | null {
  if (!context || typeof context !== 'object') return null
  const candidate = context as { resourceKind?: unknown; resourceId?: unknown; personId?: unknown }
  if (typeof candidate.personId === 'string' && candidate.personId.trim()) return candidate.personId
  if (candidate.resourceKind !== 'customers.person') return null
  return typeof candidate.resourceId === 'string' && candidate.resourceId.trim() ? candidate.resourceId : null
}

export default function PersonOutreachTab({ context }: InjectionWidgetComponentProps<unknown, unknown>) {
  const t = useT()
  const personId = readPersonId(context)
  const [prospects, setProspects] = React.useState<ProspectRow[]>([])
  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  React.useEffect(() => {
    if (!personId) return
    let cancelled = false
    setLoading(true)
    setError(null)
    const params = new URLSearchParams({ customerPersonId: personId, page: '1', pageSize: '20' })
    apiCall<ProspectListResponse>(`/api/prospects/prospects?${params.toString()}`)
      .then((response) => {
        if (cancelled) return
        if (response.ok && response.result) {
          const items = Array.isArray(response.result.items) ? response.result.items : []
          setProspects(items)
          setSelectedId((current) => current ?? items[0]?.id ?? null)
          return
        }
        if (response.status === 403) {
          setProspects([])
          return
        }
        setError(t('outreach.personTab.error', 'Failed to load prospects for this person.'))
      })
      .catch(() => {
        if (!cancelled) setError(t('outreach.personTab.error', 'Failed to load prospects for this person.'))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [personId, t])

  if (!personId) return null
  if (loading) return <LoadingMessage label={t('outreach.loading', 'Loading outreach…')} />
  if (error) return <ErrorMessage label={error} />
  if (prospects.length === 0 || !selectedId) {
    return (
      <EmptyState
        size="sm"
        variant="subtle"
        icon={<Send className="size-5" aria-hidden />}
        title={t('outreach.personTab.empty.title', 'Not a prospect yet')}
        description={t('outreach.personTab.empty.description', 'Outreach starts once this person is a seat on a prospect company.')}
        className="border border-dashed border-border"
      />
    )
  }

  return (
    <div className="space-y-3" data-testid="outreach-person-tab">
      {prospects.length > 1 ? (
        <div className="flex flex-wrap gap-2">
          {prospects.map((prospect, index) => (
            <Button
              key={prospect.id}
              type="button"
              size="sm"
              variant={prospect.id === selectedId ? 'default' : 'outline'}
              onClick={() => setSelectedId(prospect.id)}
            >
              {t('outreach.personTab.prospect', 'Prospect {index}', { index: String(index + 1) })}
              <OutreachStateBadge state={prospect.outreachState ?? null} />
            </Button>
          ))}
        </div>
      ) : null}
      <OutreachWorkspace key={selectedId} prospectId={selectedId} />
    </div>
  )
}
