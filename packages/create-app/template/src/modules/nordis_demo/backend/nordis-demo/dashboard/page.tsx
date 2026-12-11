"use client"

import * as React from 'react'
import { Page, PageHeader, PageBody } from '@open-mercato/ui/backend/Page'
import { AlertTriangle, CheckCircle2, Gift, Inbox, Layers, ReceiptText, Timer, TrendingUp } from 'lucide-react'
import { Alert, AlertDescription } from '@open-mercato/ui/primitives/alert'
import { BarChart } from '@open-mercato/ui/backend/charts'
import { ErrorMessage } from '@open-mercato/ui/backend/detail'
import { apiCall } from '@open-mercato/ui/backend/utils/apiCall'
import { useAppEvent } from '@open-mercato/ui/backend/injection/useAppEvent'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import type { NordisDashboard } from '../../../data/validators'
import { NordisWrongTenantAlert } from '../../../components/NordisWrongTenantAlert'
import { DashboardKpiGroup, type DashboardKpi } from '../../../components/home/DashboardKpiGroup'
import { countryFlag } from '../../../lib/flags'

export default function NordisDashboardPage() {
  const t = useT()
  const [data, setData] = React.useState<NordisDashboard | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [wrongTenant, setWrongTenant] = React.useState(false)

  const load = React.useCallback(async () => {
    try {
      const response = await apiCall<NordisDashboard | { error?: string; code?: string }>('/api/nordis_demo/dashboard')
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
      setError(t('nordis_demo.dashboard.loadError', 'Could not load the dashboard.'))
    } finally {
      setLoading(false)
    }
  }, [t])

  React.useEffect(() => {
    void load()
  }, [load])

  useAppEvent('warranty_claims.claim.status_changed', () => { void load() }, [load])
  useAppEvent('nordis_demo.lot_alert.updated', () => { void load() }, [load])

  const currency = data?.currency ?? 'EUR'
  const money = (value: number) => new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 0 }).format(value)
  const percent = (value: number) => `${Math.round(value * 1000) / 10}%`
  const hours = (value: number) => t('nordis_demo.dashboard.hoursValue', '{hours} h', { hours: value })

  const activeAlerts = data?.activeLotAlerts ?? 0

  const speed: DashboardKpi[] = [
    { key: 'claims', title: t('nordis_demo.dashboard.kpi.claims', 'Claims'), value: data?.claimCount ?? null, icon: Inbox, tone: 'info' },
    { key: 'decided', title: t('nordis_demo.dashboard.kpi.decided', 'Decided claims'), value: data?.decidedCount ?? null, icon: CheckCircle2, tone: 'success' },
    {
      key: 'avgDecision',
      title: t('nordis_demo.dashboard.kpi.avgDecision', 'Average time to decision'),
      value: data?.avgHoursToDecision ?? null,
      formatValue: hours,
      icon: Timer,
      tone: 'info',
      caption: t('nordis_demo.dashboard.caption.avgDecision', 'From submission to the first decision'),
    },
  ]
  const quality: DashboardKpi[] = [
    {
      key: 'applicationErrorShare',
      title: t('nordis_demo.dashboard.kpi.applicationErrorShare', 'Application-error share'),
      value: data?.applicationErrorShare ?? null,
      formatValue: percent,
      icon: AlertTriangle,
      tone: 'warning',
      caption: t('nordis_demo.dashboard.caption.applicationErrorShare', 'Decided claims caused by wrong application'),
    },
    {
      key: 'activeLotAlerts',
      title: t('nordis_demo.dashboard.kpi.activeLotAlerts', 'Active lot alerts'),
      value: data?.activeLotAlerts ?? null,
      icon: Layers,
      tone: activeAlerts > 0 ? 'error' : 'success',
      caption: t('nordis_demo.dashboard.caption.activeLotAlerts', 'Lots with claims from several countries'),
    },
  ]
  const commercial: DashboardKpi[] = [
    {
      key: 'creditNotesAvoided',
      title: t('nordis_demo.dashboard.kpi.creditNotesAvoided', 'Credit notes avoided'),
      value: data?.creditNotesAvoidedValue ?? null,
      formatValue: money,
      icon: ReceiptText,
      tone: 'success',
      caption: t('nordis_demo.dashboard.caption.creditNotesAvoided', 'Claim value rejected as application errors'),
    },
    { key: 'goodwillOffers', title: t('nordis_demo.dashboard.kpi.goodwillOffers', 'Goodwill offers'), value: data?.goodwillOffers ?? null, icon: Gift, tone: 'info' },
    {
      key: 'goodwillSales',
      title: t('nordis_demo.dashboard.kpi.goodwillSales', 'Sales from goodwill offers (est.)'),
      value: data?.goodwillSalesValue ?? null,
      formatValue: money,
      icon: TrendingUp,
      tone: 'success',
      caption: t('nordis_demo.dashboard.caption.goodwillSales', 'Estimated value of the follow-up orders'),
    },
  ]

  const countryData = (data?.byCountry ?? []).map((entry) => ({
    country: `${countryFlag(entry.country)} ${entry.country}`.trim(),
    count: entry.count,
  }))

  return (
    <Page>
      <PageHeader
        title={t('nordis_demo.dashboard.title', 'Claims dashboard (demo data)')}
        description={t('nordis_demo.dashboard.description', 'Claim handling KPIs across all demo countries.')}
      />
      <PageBody>
        <div className="flex flex-col gap-6">
          <Alert status="information" style="lighter" size="xs" data-testid="nordis-dashboard-demo-data">
            <AlertDescription className="text-xs text-muted-foreground">
              <span className="font-medium text-foreground">{t('nordis_demo.dashboard.demoDataTitle', 'Demo data')}:</span>{' '}
              {t('nordis_demo.dashboard.demoDataBody', 'Figures include about 15 seeded historical claims from the last 90 days plus the claims sent from the demo inbox. They are not real business results.')}
            </AlertDescription>
          </Alert>
          {wrongTenant ? <NordisWrongTenantAlert /> : null}
          {error ? <ErrorMessage label={error} /> : null}
          {!wrongTenant ? (
            <>
              <div className="grid gap-6 lg:grid-cols-3">
                <DashboardKpiGroup
                  testId="nordis-dashboard-speed"
                  title={t('nordis_demo.dashboard.group.speed', 'Speed')}
                  description={t('nordis_demo.dashboard.group.speedHint', 'How fast claims get a decision')}
                  kpis={speed}
                  loading={loading}
                />
                <DashboardKpiGroup
                  testId="nordis-dashboard-quality"
                  title={t('nordis_demo.dashboard.group.quality', 'Quality')}
                  description={t('nordis_demo.dashboard.group.qualityHint', 'What the claims tell about product and use')}
                  kpis={quality}
                  loading={loading}
                />
                <DashboardKpiGroup
                  testId="nordis-dashboard-commercial"
                  title={t('nordis_demo.dashboard.group.commercial', 'Commercial')}
                  description={t('nordis_demo.dashboard.group.commercialHint', 'Money saved and sales won back')}
                  kpis={commercial}
                  loading={loading}
                />
              </div>
              <div className="grid gap-4 lg:grid-cols-3">
                <BarChart
                  className="lg:col-span-2"
                  title={t('nordis_demo.dashboard.byStatus', 'Claims by status')}
                  data={(data?.byStatus ?? []).map((entry) => ({ status: t(`warranty_claims.status.${entry.status}`, entry.status), count: entry.count }))}
                  index="status"
                  categories={['count']}
                  showValues
                  categoryLabels={{ count: t('nordis_demo.dashboard.kpi.claims', 'Claims') }}
                  loading={loading}
                  emptyMessage={t('nordis_demo.dashboard.empty', 'No claims yet.')}
                />
                <BarChart
                  title={t('nordis_demo.dashboard.byCountry', 'Claims by country')}
                  data={countryData}
                  index="country"
                  categories={['count']}
                  showValues
                  categoryLabels={{ count: t('nordis_demo.dashboard.kpi.claims', 'Claims') }}
                  loading={loading}
                  emptyMessage={t('nordis_demo.dashboard.empty', 'No claims yet.')}
                />
              </div>
            </>
          ) : null}
        </div>
      </PageBody>
    </Page>
  )
}
