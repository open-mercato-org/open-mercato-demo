"use client"

import * as React from 'react'
import { ChevronRight, ShieldAlert, ShieldCheck } from 'lucide-react'
import { Page, PageHeader, PageBody } from '@open-mercato/ui/backend/Page'
import { ErrorMessage, LoadingMessage } from '@open-mercato/ui/backend/detail'
import { EmptyState } from '@open-mercato/ui/primitives/empty-state'
import { readApiResultOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { useAppEvent } from '@open-mercato/ui/backend/injection/useAppEvent'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { SelenaStatusBadge } from '../../../components/SelenaStatusBadge'
import { useSelenaFormatters } from '../../../components/useSelenaFormatters'
import { CountryChip, alertBadgeValue, claimCountLabel } from '../../../components/lot-alert/lotAlertUi'

type LotAlertRow = {
  alertId: string
  lotNumber: string
  status: 'active' | 'decided'
  detectedAt: string
  claimCount: number
  countries: string[]
}

function LotAlertCard({ row }: { row: LotAlertRow }) {
  const t = useT()
  const { formatRelative, formatDateTime } = useSelenaFormatters()
  const active = row.status === 'active'
  const Icon = active ? ShieldAlert : ShieldCheck
  const tileClass = active
    ? 'border-status-warning-border bg-status-warning-bg text-status-warning-icon'
    : 'border-status-success-border bg-status-success-bg text-status-success-icon'
  return (
    <li>
      <a
        href={`/backend/selena-demo/lot-alerts/${row.alertId}`}
        className="group flex flex-wrap items-center gap-4 rounded-xl border border-border bg-card p-4 transition-colors hover:bg-muted/40"
        data-testid="selena-lot-alert-row"
      >
        <span data-selena-chamfer="sm" className={`flex size-10 shrink-0 items-center justify-center rounded-lg border ${tileClass}`}>
          <Icon className="size-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {t('selena_demo.lotAlert.title', 'Lot quality alert')}
            </span>
            <SelenaStatusBadge kind="alert" value={alertBadgeValue(row.status)} />
          </div>
          <div className="font-mono text-base font-semibold">{row.lotNumber}</div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {row.countries.map((country) => <CountryChip key={country} country={country} />)}
        </div>
        <div className="flex min-w-32 flex-col items-end gap-0.5 text-right">
          <span className="text-sm font-medium">{claimCountLabel(t, row.claimCount)}</span>
          <span className="text-xs text-muted-foreground" title={formatDateTime(row.detectedAt) ?? undefined}>
            {t('selena_demo.lotAlerts.detectedRelative', 'Detected {when}', { when: formatRelative(row.detectedAt) ?? '—' })}
          </span>
        </div>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden />
      </a>
    </li>
  )
}

export default function SelenaLotAlertsPage() {
  const t = useT()
  const [rows, setRows] = React.useState<LotAlertRow[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)

  const load = React.useCallback(async () => {
    try {
      const result = await readApiResultOrThrow<{ items: LotAlertRow[] }>('/api/selena_demo/lot-alerts')
      setRows(result.items)
      setError(null)
    } catch {
      setError(t('selena_demo.lotAlerts.loadError', 'Could not load lot alerts.'))
    } finally {
      setLoading(false)
    }
  }, [t])

  React.useEffect(() => {
    void load()
  }, [load])

  useAppEvent('selena_demo.lot_alert.updated', () => { void load() }, [load])
  useAppEvent('selena_demo.lot_cluster.detected', () => { void load() }, [load])

  return (
    <Page>
      <PageHeader
        title={t('selena_demo.lotAlerts.title', 'Lot quality alerts')}
        description={t('selena_demo.lotAlerts.description', 'When claims on one production lot arrive from several countries, agents open an alert, summarise the evidence and propose actions for the quality manager.')}
      />
      <PageBody>
        {loading && rows.length === 0 ? (
          <LoadingMessage label={t('selena_demo.lotAlerts.loading', 'Loading lot alerts…')} />
        ) : error ? (
          <ErrorMessage label={error} />
        ) : rows.length === 0 ? (
          <EmptyState
            variant="outlined"
            icon={<ShieldCheck className="size-5" aria-hidden />}
            title={t('selena_demo.lotAlerts.emptyTitle', 'No lot quality alerts')}
            description={t('selena_demo.lotAlerts.emptyDescription', 'An alert opens when 3 claims on one lot come from 2+ countries within 30 days.')}
          />
        ) : (
          <ul className="flex flex-col gap-3" data-testid="selena-lot-alerts">
            {rows.map((row) => <LotAlertCard key={row.alertId} row={row} />)}
          </ul>
        )}
      </PageBody>
    </Page>
  )
}
