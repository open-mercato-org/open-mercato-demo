"use client"

import * as React from 'react'
import { Page, PageHeader, PageBody } from '@open-mercato/ui/backend/Page'
import { Alert, AlertDescription, AlertTitle } from '@open-mercato/ui/primitives/alert'
import { KpiCard, BarChart } from '@open-mercato/ui/backend/charts'
import { ErrorMessage } from '@open-mercato/ui/backend/detail'
import { apiCall } from '@open-mercato/ui/backend/utils/apiCall'
import { useAppEvent } from '@open-mercato/ui/backend/injection/useAppEvent'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import type { SelenaDashboard } from '../../../data/validators'
import { SelenaWrongTenantAlert } from '../../../components/SelenaWrongTenantAlert'

export default function SelenaDashboardPage() {
  const t = useT()
  const [data, setData] = React.useState<SelenaDashboard | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [wrongTenant, setWrongTenant] = React.useState(false)

  const load = React.useCallback(async () => {
    try {
      const response = await apiCall<SelenaDashboard | { error?: string; code?: string }>('/api/selena_demo/dashboard')
      const body = response.result
      if (response.status === 409 && body && 'code' in body && body.code === 'not_demo_tenant') {
        setWrongTenant(true)
        setData(null)
        setError(null)
        return
      }
      if (!response.ok || !body || !('demoData' in body)) throw new Error('[internal] dashboard request failed')
      setWrongTenant(false)
      setData(body)
      setError(null)
    } catch {
      setError(t('selena_demo.dashboard.loadError', 'Could not load the dashboard.'))
    } finally {
      setLoading(false)
    }
  }, [t])

  React.useEffect(() => {
    void load()
  }, [load])

  useAppEvent('warranty_claims.claim.status_changed', () => { void load() }, [load])
  useAppEvent('selena_demo.lot_alert.updated', () => { void load() }, [load])

  const currency = data?.currency ?? 'EUR'
  const money = (value: number) => new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 0 }).format(value)
  const percent = (value: number) => `${Math.round(value * 1000) / 10}%`
  const hours = (value: number) => t('selena_demo.dashboard.hoursValue', '{hours} h', { hours: value })

  return (
    <Page>
      <PageHeader
        title={t('selena_demo.dashboard.title', 'Claims dashboard (demo data)')}
        description={t('selena_demo.dashboard.description', 'Claim handling KPIs across all demo countries.')}
      />
      <PageBody>
        <div className="flex flex-col gap-4">
          <Alert status="warning" style="lighter" data-testid="selena-dashboard-demo-data">
            <AlertTitle>{t('selena_demo.dashboard.demoDataTitle', 'Demo data')}</AlertTitle>
            <AlertDescription>
              {t('selena_demo.dashboard.demoDataBody', 'Figures include about 15 seeded historical claims from the last 90 days plus the claims sent from the demo inbox. They are not real business results.')}
            </AlertDescription>
          </Alert>
          {wrongTenant ? <SelenaWrongTenantAlert /> : null}
          {error ? <ErrorMessage label={error} /> : null}
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <KpiCard title={t('selena_demo.dashboard.kpi.claims', 'Claims')} value={data?.claimCount ?? null} loading={loading} />
            <KpiCard title={t('selena_demo.dashboard.kpi.decided', 'Decided claims')} value={data?.decidedCount ?? null} loading={loading} />
            <KpiCard
              title={t('selena_demo.dashboard.kpi.avgDecision', 'Average time to decision')}
              value={data?.avgHoursToDecision ?? null}
              formatValue={hours}
              loading={loading}
            />
            <KpiCard
              title={t('selena_demo.dashboard.kpi.applicationErrorShare', 'Application-error share')}
              value={data?.applicationErrorShare ?? null}
              formatValue={percent}
              loading={loading}
            />
            <KpiCard
              title={t('selena_demo.dashboard.kpi.creditNotesAvoided', 'Credit notes avoided')}
              value={data?.creditNotesAvoidedValue ?? null}
              formatValue={money}
              loading={loading}
            />
            <KpiCard
              title={t('selena_demo.dashboard.kpi.goodwillOffers', 'Goodwill offers')}
              value={data?.goodwillOffers ?? null}
              loading={loading}
            />
            <KpiCard
              title={t('selena_demo.dashboard.kpi.goodwillSales', 'Sales from goodwill offers (est.)')}
              value={data?.goodwillSalesValue ?? null}
              formatValue={money}
              loading={loading}
            />
            <KpiCard
              title={t('selena_demo.dashboard.kpi.activeLotAlerts', 'Active lot alerts')}
              value={data?.activeLotAlerts ?? null}
              loading={loading}
            />
          </div>
          <BarChart
            title={t('selena_demo.dashboard.byStatus', 'Claims by status')}
            data={(data?.byStatus ?? []).map((entry) => ({ status: t(`warranty_claims.status.${entry.status}`, entry.status), count: entry.count }))}
            index="status"
            categories={['count']}
            categoryLabels={{ count: t('selena_demo.dashboard.kpi.claims', 'Claims') }}
            loading={loading}
            emptyMessage={t('selena_demo.dashboard.empty', 'No claims yet.')}
          />
        </div>
      </PageBody>
    </Page>
  )
}
