"use client"

import { useT } from '@open-mercato/shared/lib/i18n/context'
import { DraftStatusBadge } from './badges'

type OutreachCellValue = {
  draftStatus?: unknown
  draftChannel?: unknown
  notLogged?: unknown
} | null | undefined

export function DraftStatusCell({ value }: { value: unknown }) {
  const t = useT()
  const enrichment = (value && typeof value === 'object' ? value : null) as OutreachCellValue
  const status = typeof enrichment?.draftStatus === 'string' ? enrichment.draftStatus : null
  if (!status) return <span className="text-xs text-muted-foreground">{t('outreach.workList.noDraft', 'No draft')}</span>
  const channel = typeof enrichment?.draftChannel === 'string' ? enrichment.draftChannel : null
  return (
    <span className="inline-flex flex-wrap items-center gap-1" data-testid="outreach-work-list-draft">
      <DraftStatusBadge status={status} />
      {channel ? <span className="text-xs text-muted-foreground">{t(`outreach.channel.${channel}`, channel)}</span> : null}
      {enrichment?.notLogged === true ? (
        <span className="text-xs text-status-warning-text">{t('outreach.workList.notLogged', 'Not logged')}</span>
      ) : null}
    </span>
  )
}
