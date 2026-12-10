"use client"

import * as React from 'react'
import type { LegacyColumnDef as ColumnDef } from '@tanstack/react-table/legacy'
import { Page, PageBody } from '@open-mercato/ui/backend/Page'
import { DataTable } from '@open-mercato/ui/backend/DataTable'
import { Badge } from '@open-mercato/ui/primitives/badge'
import { readApiResultOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { useAppEvent } from '@open-mercato/ui/backend/injection/useAppEvent'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { countryFlag } from '../../../lib/flags'

type LotAlertRow = {
  alertId: string
  lotNumber: string
  status: 'active' | 'decided'
  detectedAt: string
  claimCount: number
  countries: string[]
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

  const columns = React.useMemo<ColumnDef<LotAlertRow>[]>(() => [
    { accessorKey: 'lotNumber', header: t('selena_demo.lotAlerts.columns.lot', 'Lot'), cell: ({ row }) => <span className="font-mono">{row.original.lotNumber}</span> },
    {
      accessorKey: 'status',
      header: t('selena_demo.lotAlerts.columns.status', 'Status'),
      cell: ({ row }) => (
        <Badge variant={row.original.status === 'active' ? 'warning' : 'success'} dot>
          {t(`selena_demo.lotAlert.status.${row.original.status}`, row.original.status)}
        </Badge>
      ),
    },
    { accessorKey: 'claimCount', header: t('selena_demo.lotAlerts.columns.claims', 'Claims') },
    {
      accessorKey: 'countries',
      header: t('selena_demo.lotAlerts.columns.countries', 'Countries'),
      cell: ({ row }) => row.original.countries.map((country) => `${countryFlag(country)} ${country}`).join('  '),
    },
    {
      accessorKey: 'detectedAt',
      header: t('selena_demo.lotAlerts.columns.detectedAt', 'Detected'),
      cell: ({ row }) => new Date(row.original.detectedAt).toLocaleString(),
    },
  ], [t])

  return (
    <Page>
      <PageBody>
        <DataTable<LotAlertRow>
          title={t('selena_demo.lotAlerts.title', 'Lot quality alerts')}
          columns={columns}
          data={rows}
          isLoading={loading}
          error={error}
          emptyState={t('selena_demo.lotAlerts.empty', 'No lot quality alerts. An alert opens when 3 claims on the same lot arrive from at least 2 countries within 30 days.')}
          onRowClick={(row) => { window.location.href = `/backend/selena-demo/lot-alerts/${row.alertId}` }}
        />
      </PageBody>
    </Page>
  )
}
