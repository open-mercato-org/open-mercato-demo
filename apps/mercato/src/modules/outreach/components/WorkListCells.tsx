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
  if (!status) {
    return (
      <span className="text-muted-foreground" aria-label={t('outreach.workList.noDraft', 'No draft')} title={t('outreach.workList.noDraft', 'No draft')}>
        —
      </span>
    )
  }
  const channel = typeof enrichment?.draftChannel === 'string' ? enrichment.draftChannel : null
  return (
    <span
      className="inline-flex items-center gap-2 whitespace-nowrap"
      data-testid="outreach-work-list-draft"
      title={channel ? t(`outreach.channel.${channel}`, channel) : undefined}
    >
      <DraftStatusBadge status={status} />
      {enrichment?.notLogged === true ? (
        <span className="text-xs font-medium text-status-warning-text">{t('outreach.workList.notLogged', 'Not logged')}</span>
      ) : null}
    </span>
  )
}
