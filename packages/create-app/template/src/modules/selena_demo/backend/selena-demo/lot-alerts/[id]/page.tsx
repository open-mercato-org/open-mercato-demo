"use client"

import * as React from 'react'
import { Page, PageHeader, PageBody } from '@open-mercato/ui/backend/Page'
import { Card, CardContent, CardHeader, CardTitle } from '@open-mercato/ui/primitives/card'
import { Badge } from '@open-mercato/ui/primitives/badge'
import { Button } from '@open-mercato/ui/primitives/button'
import { ErrorMessage, LoadingMessage, RecordNotFoundState } from '@open-mercato/ui/backend/detail'
import { apiCall } from '@open-mercato/ui/backend/utils/apiCall'
import { useAppEvent } from '@open-mercato/ui/backend/injection/useAppEvent'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import type { SelenaLotAlertView } from '../../../../data/validators'
import { countryFlag } from '../../../../lib/flags'

type LoadState = { kind: 'loading' } | { kind: 'error' } | { kind: 'not_found' } | { kind: 'ready'; view: SelenaLotAlertView }

function Section({ title, children, testId }: { title: string; children: React.ReactNode; testId?: string }) {
  return (
    <Card data-testid={testId}>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">{children}</CardContent>
    </Card>
  )
}

function DecisionBadge({ value }: { value: 'approve' | 'reject' | undefined }) {
  const t = useT()
  if (!value) return <Badge variant="neutral">{t('selena_demo.lotAlert.decision.pending', 'Awaiting QA decision')}</Badge>
  return value === 'approve'
    ? <Badge variant="success" dot>{t('selena_demo.lotAlert.decision.approve', 'Approved')}</Badge>
    : <Badge variant="error" dot>{t('selena_demo.lotAlert.decision.reject', 'Rejected')}</Badge>
}

export default function SelenaLotAlertPage({ params }: { params?: { id?: string } }) {
  const t = useT()
  const alertId = typeof params?.id === 'string' ? params.id : ''
  const [state, setState] = React.useState<LoadState>({ kind: 'loading' })

  const load = React.useCallback(async () => {
    if (!alertId) {
      setState({ kind: 'not_found' })
      return
    }
    const response = await apiCall<SelenaLotAlertView>(`/api/selena_demo/lot-alerts/${encodeURIComponent(alertId)}`)
    if (response.status === 404) setState({ kind: 'not_found' })
    else if (!response.ok || !response.result) setState({ kind: 'error' })
    else setState({ kind: 'ready', view: response.result })
  }, [alertId])

  React.useEffect(() => {
    void load()
  }, [load])

  useAppEvent('selena_demo.lot_alert.updated', () => { void load() }, [load])
  useAppEvent('workflows.instance.*', () => { void load() }, [load])
  useAppEvent('agent_orchestrator.*', () => { void load() }, [load])

  if (state.kind === 'loading') return <Page><PageBody><LoadingMessage label={t('selena_demo.lotAlert.loading', 'Loading lot alert…')} /></PageBody></Page>
  if (state.kind === 'error') return <Page><PageBody><ErrorMessage label={t('selena_demo.lotAlert.loadError', 'Could not load the lot alert.')} /></PageBody></Page>
  if (state.kind === 'not_found') {
    return (
      <Page>
        <PageBody>
          <RecordNotFoundState
            label={t('selena_demo.lotAlert.notFound', 'Lot alert not found')}
            backHref="/backend/selena-demo/lot-alerts"
            backLabel={t('selena_demo.lotAlerts.title', 'Lot quality alerts')}
          />
        </PageBody>
      </Page>
    )
  }

  const { view } = state
  const decisions = view.decisions ?? {}
  return (
    <Page>
      <PageHeader
        title={t('selena_demo.lotAlert.heading', 'Lot {lot}', { lot: view.lotNumber })}
        description={t('selena_demo.lotAlert.description', 'Claims on this lot came from several countries in a short time. Agents prepared a summary and proposed actions; the quality manager approves each one separately.')}
        actions={view.pendingTaskId ? (
          <Button asChild>
            <a href={`/backend/tasks/${view.pendingTaskId}`} data-testid="selena-lot-alert-task">
              {t('selena_demo.lotAlert.openTask', 'Open QA decision task')}
            </a>
          </Button>
        ) : undefined}
      />
      <PageBody>
        <div className="flex flex-col gap-4" data-testid="selena-lot-alert">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={view.status === 'active' ? 'warning' : 'success'} dot>
              {t(`selena_demo.lotAlert.status.${view.status}`, view.status)}
            </Badge>
            {view.sku ? <Badge variant="outline">{view.sku}</Badge> : null}
            {view.countries.map((entry) => (
              <Badge key={entry.country} variant="muted">{`${countryFlag(entry.country)} ${entry.country} · ${entry.claims}`}</Badge>
            ))}
          </div>
          <ol className="flex flex-wrap items-center gap-2" data-testid="selena-lot-alert-milestones">
            {view.milestones.map((milestone) => (
              <li key={milestone.key}>
                <Badge variant={milestone.reached ? 'success' : 'neutral'} dot>
                  {t(`selena_demo.lotAlert.milestones.${milestone.key}`, milestone.label)}
                </Badge>
              </li>
            ))}
          </ol>
          <div className="grid gap-4 lg:grid-cols-2">
            <Section title={t('selena_demo.lotAlert.claims', 'Linked claims')}>
              <ul className="flex flex-col gap-2">
                {view.claims.map((claim) => (
                  <li key={claim.claimId} className="flex flex-wrap items-center justify-between gap-2">
                    <Button asChild variant="link" size="sm">
                      <a href={`/backend/warranty_claims/${claim.claimId}`}>
                        {`${claim.country ? countryFlag(claim.country) : ''} ${claim.claimNumber ?? claim.claimId}`}
                      </a>
                    </Button>
                    <span className="text-muted-foreground">{claim.customerName ?? ''}</span>
                    <Badge variant="outline">{t(`warranty_claims.status.${claim.status}`, claim.status)}</Badge>
                  </li>
                ))}
              </ul>
            </Section>
            <Section title={t('selena_demo.lotAlert.lotStatus', 'Lot status in warehouses')}>
              <ul className="flex flex-col gap-1">
                {view.lotStatuses.map((entry, index) => (
                  <li key={`${entry.organizationName ?? 'org'}-${index}`} className="flex items-center justify-between gap-2">
                    <span>{entry.organizationName ?? '—'}</span>
                    <Badge variant={entry.status === 'hold' ? 'error' : 'neutral'}>{entry.status ?? '—'}</Badge>
                  </li>
                ))}
              </ul>
            </Section>
          </div>
          <Section title={t('selena_demo.lotAlert.summary', 'Researcher summary')} testId="selena-lot-alert-summary">
            {view.evidence ? (
              <>
                <p className="whitespace-pre-line">{view.evidence.summaryPl}</p>
                {view.evidence.symptoms.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {view.evidence.symptoms.map((symptom) => <Badge key={symptom} variant="muted">{symptom}</Badge>)}
                  </div>
                ) : null}
                <p className="text-muted-foreground">
                  {view.evidence.allWithinProductRange
                    ? t('selena_demo.lotAlert.withinRange', 'All installations were within the product temperature range — this points to the lot, not to application errors.')
                    : t('selena_demo.lotAlert.notWithinRange', 'Some installations were outside the product temperature range.')}
                </p>
              </>
            ) : <p className="text-muted-foreground">{t('selena_demo.lotAlert.summaryPending', 'The researcher agent is still working.')}</p>}
          </Section>
          {view.actions ? (
            <div className="grid gap-4 lg:grid-cols-3">
              <Section title={t('selena_demo.lotAlert.actions.block', 'Lot block proposal')} testId="selena-lot-alert-block">
                <DecisionBadge value={decisions.lotBlock} />
                <p>{view.actions.lotBlock.reason}</p>
                <ul className="flex flex-col gap-1 text-muted-foreground">
                  {view.actions.lotBlock.locations.map((location) => (
                    <li key={`${location.warehouseCode}-${location.city ?? ''}`}>
                      {[location.country ? countryFlag(location.country) : null, location.warehouseCode, location.city, location.quantity !== null ? `× ${location.quantity}` : null].filter(Boolean).join(' ')}
                    </li>
                  ))}
                </ul>
              </Section>
              <Section title={t('selena_demo.lotAlert.actions.summary', 'Quality summary (PL/EN)')} testId="selena-lot-alert-quality-summary">
                <DecisionBadge value={decisions.qualitySummary} />
                <p className="font-medium">{view.actions.qualitySummary.titlePl}</p>
                <p className="whitespace-pre-line">{view.actions.qualitySummary.summaryPl}</p>
                <p className="font-medium">{view.actions.qualitySummary.titleEn}</p>
                <p className="whitespace-pre-line text-muted-foreground">{view.actions.qualitySummary.summaryEn}</p>
              </Section>
              <Section title={t('selena_demo.lotAlert.actions.lab', 'Lab analysis task')} testId="selena-lot-alert-lab">
                <DecisionBadge value={decisions.labTask} />
                <p className="font-medium">{view.actions.labTask.title}</p>
                <p>{view.actions.labTask.description}</p>
                <p className="text-muted-foreground">
                  {t('selena_demo.lotAlert.labDue', '{role}, due {date}', { role: view.actions.labTask.assigneeRole, date: view.actions.labTask.dueDate })}
                </p>
              </Section>
            </div>
          ) : null}
          {view.workflow ? (
            <Button asChild variant="link" size="sm">
              <a href={`/backend/instances/${view.workflow.instanceId}`}>{t('selena_demo.lotAlert.openWorkflow', 'Open workflow instance')}</a>
            </Button>
          ) : null}
        </div>
      </PageBody>
    </Page>
  )
}
