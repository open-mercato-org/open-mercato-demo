"use client"

import * as React from 'react'
import { Bot, ExternalLink, Package, ShieldAlert, ShieldCheck, Thermometer } from 'lucide-react'
import { Page, PageBody } from '@open-mercato/ui/backend/Page'
import { Button } from '@open-mercato/ui/primitives/button'
import { StepIndicator, type StepIndicatorStep } from '@open-mercato/ui/primitives/step-indicator'
import { ErrorMessage, LoadingMessage, RecordNotFoundState } from '@open-mercato/ui/backend/detail'
import { apiCall } from '@open-mercato/ui/backend/utils/apiCall'
import { useAppEvent } from '@open-mercato/ui/backend/injection/useAppEvent'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { LOT_ALERT_DECISION_KEYS, type NordisLotAlertView } from '../../../../data/validators'
import { countryFlag } from '../../../../lib/flags'
import { NordisStatusBadge } from '../../../../components/NordisStatusBadge'
import { StorySection } from '../../../../components/StorySection'
import { NextStepCallout, type NextStepTone } from '../../../../components/NextStepCallout'
import { useNordisFormatters } from '../../../../components/useNordisFormatters'
import { agentLabel, formatElapsed } from '../../../../components/labels'
import { CountryChip, alertBadgeValue, type Translate } from '../../../../components/lot-alert/lotAlertUi'
import { LotAlertDecisionSection, LotBlockNowButton } from '../../../../components/lot-alert/LotAlertDecision'

type LoadState = { kind: 'loading' } | { kind: 'error' } | { kind: 'not_found' } | { kind: 'ready'; view: NordisLotAlertView }

function isExecuted(view: NordisLotAlertView): boolean {
  return view.milestones.some((milestone) => milestone.key === 'execution' && milestone.reached)
}

function holdCountries(view: NordisLotAlertView): string[] {
  const fromLocations = (view.actions?.lotBlock.locations ?? [])
    .map((location) => location.country)
    .filter((country): country is string => Boolean(country))
  const source = fromLocations.length > 0 ? fromLocations : view.countries.map((entry) => entry.country)
  return Array.from(new Set(source))
}

function nextStep(view: NordisLotAlertView, t: Translate): { tone: NextStepTone; eyebrow: string; description: string; showTask: boolean } {
  if (isExecuted(view)) {
    const blocked = view.decisions?.lotBlock === 'approve'
    return {
      tone: 'success',
      eyebrow: t('nordis_demo.lotAlert.next.doneEyebrow', 'Done'),
      description: blocked
        ? t('nordis_demo.lotAlert.next.doneBlocked', 'Lot on hold in {countries}; claims released.', { countries: holdCountries(view).join(', ') })
        : t('nordis_demo.lotAlert.next.doneNotBlocked', 'Decisions applied; claims released.'),
      showTask: false,
    }
  }
  if (view.pendingTaskId) {
    const pending = LOT_ALERT_DECISION_KEYS.filter((key) => !view.decisions?.[key]).length || LOT_ALERT_DECISION_KEYS.length
    return {
      tone: 'warning',
      eyebrow: t('nordis_demo.lotAlert.next.waitingEyebrow', 'Next step'),
      description: t('nordis_demo.lotAlert.next.waiting', 'Waiting for the quality manager to decide {count} proposals', { count: pending }),
      showTask: true,
    }
  }
  const eyebrow = t('nordis_demo.lotAlert.next.workingEyebrow', 'Agents working')
  if (view.status === 'decided') {
    return { tone: 'info', eyebrow, description: t('nordis_demo.lotAlert.next.executing', 'Executing the approved actions…'), showTask: false }
  }
  if (!view.evidence) {
    return { tone: 'info', eyebrow, description: t('nordis_demo.lotAlert.next.researching', 'The lot quality researcher is summarising the linked claims…'), showTask: false }
  }
  if (!view.actions) {
    return { tone: 'info', eyebrow, description: t('nordis_demo.lotAlert.next.proposing', 'The actions agent is preparing proposals…'), showTask: false }
  }
  return { tone: 'info', eyebrow, description: t('nordis_demo.lotAlert.next.preparingTask', 'Preparing the quality manager decision task…'), showTask: false }
}

function milestoneSteps(view: NordisLotAlertView, t: Translate): StepIndicatorStep[] {
  const ordered = [...view.milestones].sort((left, right) => left.order - right.order)
  const firstOpen = ordered.findIndex((milestone) => !milestone.reached)
  return ordered.map((milestone, index) => ({
    id: milestone.key,
    label: t(`nordis_demo.lotAlert.milestones.${milestone.key}`, milestone.label),
    status: milestone.reached ? 'complete' : index === firstOpen ? 'current' : 'pending',
  }))
}

function Hero({ view }: { view: NordisLotAlertView }) {
  const t = useT()
  const { formatRelative, formatDateTime } = useNordisFormatters()
  const active = view.status === 'active'
  const Icon = active ? ShieldAlert : ShieldCheck
  const tileClass = active
    ? 'border-status-warning-border bg-status-warning-bg text-status-warning-icon'
    : 'border-status-success-border bg-status-success-bg text-status-success-icon'
  return (
    <div className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-border bg-card p-5" data-testid="nordis-lot-alert-hero">
      <div className="flex min-w-0 flex-1 items-start gap-4">
        <span data-nordis-chamfer="sm" className={`flex size-12 shrink-0 items-center justify-center rounded-xl border ${tileClass}`}>
          <Icon className="size-6" aria-hidden />
        </span>
        <div className="min-w-0 flex-1 space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t('nordis_demo.lotAlert.title', 'Lot quality alert')}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-mono text-2xl font-semibold leading-tight">{view.lotNumber}</h1>
            <NordisStatusBadge kind="alert" value={alertBadgeValue(view.status)} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {view.sku ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/40 px-2.5 py-0.5 text-xs font-medium" data-testid="nordis-lot-alert-sku">
                <Package className="size-3.5 text-muted-foreground" aria-hidden />
                <span className="font-mono">{view.sku}</span>
              </span>
            ) : null}
            {view.countries.map((entry) => <CountryChip key={entry.country} country={entry.country} count={entry.claims} />)}
            <span className="text-xs text-muted-foreground" title={formatDateTime(view.detectedAt) ?? undefined}>
              {t('nordis_demo.lotAlerts.detectedRelative', 'Detected {when}', { when: formatRelative(view.detectedAt) ?? '—' })}
            </span>
          </div>
          <p className="max-w-3xl text-sm text-muted-foreground">
            {t('nordis_demo.lotAlert.description', 'Claims on this lot came from several countries in a short time. Agents prepared a summary and proposed actions; the quality manager approves each one separately.')}
          </p>
        </div>
      </div>
      {view.workflow ? (
        <Button asChild variant="outline" size="sm">
          <a href={`/backend/instances/${view.workflow.instanceId}`} data-testid="nordis-lot-alert-workflow">
            <ExternalLink className="size-4" aria-hidden />
            {t('nordis_demo.lotAlert.openWorkflow', 'Open workflow instance')}
          </a>
        </Button>
      ) : null}
    </div>
  )
}

function LinkedClaims({ view }: { view: NordisLotAlertView }) {
  const t = useT()
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border text-left text-xs text-muted-foreground">
            <th className="py-2 pr-3 font-medium">{t('nordis_demo.lotAlert.claimsTable.country', 'Country')}</th>
            <th className="py-2 pr-3 font-medium">{t('nordis_demo.lotAlert.claimsTable.claim', 'Claim')}</th>
            <th className="py-2 pr-3 font-medium">{t('nordis_demo.lotAlert.claimsTable.customer', 'Customer')}</th>
            <th className="py-2 font-medium">{t('nordis_demo.lotAlerts.columns.status', 'Status')}</th>
          </tr>
        </thead>
        <tbody>
          {view.claims.map((claim) => (
            <tr key={claim.claimId} className="border-b border-border last:border-b-0" data-testid="nordis-lot-alert-claim">
              <td className="py-2.5 pr-3">
                {claim.country ? (
                  <span className="inline-flex items-center gap-1.5">
                    <span aria-hidden>{countryFlag(claim.country)}</span>
                    <span className="font-medium">{claim.country}</span>
                  </span>
                ) : '—'}
              </td>
              <td className="py-2.5 pr-3">
                <a href={`/backend/warranty_claims/${claim.claimId}`} className="font-mono text-primary hover:underline">
                  {claim.claimNumber ?? claim.claimId}
                </a>
              </td>
              <td className="py-2.5 pr-3">{claim.customerName ?? '—'}</td>
              <td className="py-2.5"><NordisStatusBadge kind="claim" value={claim.status} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-0.5 rounded-md bg-muted/40 px-3 py-2">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm font-semibold">{value}</dd>
    </div>
  )
}

function AgentFindings({ view }: { view: NordisLotAlertView }) {
  const t = useT()
  const { formatDate } = useNordisFormatters()
  const evidence = view.evidence
  const runs = view.agentRuns ?? []
  if (!evidence) {
    return <p className="text-sm text-muted-foreground">{t('nordis_demo.lotAlert.summaryPending', 'The researcher agent is still working.')}</p>
  }
  const facts: Array<{ key: string; label: string; value: string }> = [
    { key: 'claims', label: t('nordis_demo.lotAlerts.columns.claims', 'Claims'), value: String(evidence.claimCount) },
    { key: 'countries', label: t('nordis_demo.lotAlerts.columns.countries', 'Countries'), value: String(evidence.countries.length) },
  ]
  if (evidence.productionDate) {
    facts.push({ key: 'produced', label: t('nordis_demo.lotAlert.facts.produced', 'Produced'), value: formatDate(evidence.productionDate) ?? evidence.productionDate })
  }
  if (evidence.lotAgeDays !== null) {
    facts.push({ key: 'age', label: t('nordis_demo.lotAlert.facts.lotAge', 'Lot age'), value: t('nordis_demo.lotAlert.facts.days', '{days} days', { days: evidence.lotAgeDays }) })
  }
  if (evidence.productTempRange) {
    facts.push({
      key: 'range',
      label: t('nordis_demo.lotAlert.facts.tempRange', 'Product range'),
      value: t('nordis_demo.lotAlert.facts.tempRangeValue', '{min} to {max} °C', { min: evidence.productTempRange.minC, max: evidence.productTempRange.maxC }),
    })
  }
  const withinRangeClass = evidence.allWithinProductRange
    ? 'border-status-info-border bg-status-info-bg text-status-info-text'
    : 'border-status-warning-border bg-status-warning-bg text-status-warning-text'
  return (
    <div className="flex flex-col gap-4 text-sm">
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {facts.map((fact) => <Fact key={fact.key} label={fact.label} value={fact.value} />)}
      </dl>
      <blockquote className="whitespace-pre-line border-l-2 border-border pl-3">{evidence.summaryPl}</blockquote>
      {evidence.symptoms.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {evidence.symptoms.map((symptom) => (
            <span key={symptom} className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium">{symptom}</span>
          ))}
        </div>
      ) : null}
      <div className={`flex items-start gap-2 rounded-md border px-3 py-2 ${withinRangeClass}`}>
        <Thermometer className="mt-0.5 size-4 shrink-0" aria-hidden />
        <div className="space-y-1">
          <p>
            {evidence.allWithinProductRange
              ? t('nordis_demo.lotAlert.withinRange', 'All installations were within the product temperature range — this points to the lot, not to application errors.')
              : t('nordis_demo.lotAlert.notWithinRange', 'Some installations were outside the product temperature range.')}
          </p>
          {evidence.temperatures.some((entry) => entry.ambientTempC !== null) ? (
            <p className="text-xs">
              {evidence.temperatures
                .filter((entry) => entry.ambientTempC !== null)
                .map((entry) => `${entry.city ?? '—'} ${entry.ambientTempC} °C`)
                .join(' · ')}
            </p>
          ) : null}
        </div>
      </div>
      {runs.length > 0 ? (
        <ul className="flex flex-col gap-2 border-t border-border pt-3" data-testid="nordis-lot-alert-agent-runs">
          {runs.map((run) => {
            const label = agentLabel(run.agentId)
            const elapsed = formatElapsed(run.latencyMs)
            return (
              <li key={run.runId} className="flex flex-wrap items-center gap-2">
                <Bot className="size-4 text-muted-foreground" aria-hidden />
                <span className="font-medium">{t(label.key, label.fallback)}</span>
                <NordisStatusBadge kind="run" value={run.status} />
                {elapsed ? <span className="text-xs tabular-nums text-muted-foreground">{elapsed}</span> : null}
                <a href={run.href} className="ml-auto inline-flex items-center gap-1 text-xs text-primary hover:underline">
                  {t('nordis_demo.lotAlert.viewTrace', 'View trace')}
                  <ExternalLink className="size-3" aria-hidden />
                </a>
              </li>
            )
          })}
        </ul>
      ) : null}
    </div>
  )
}

export default function NordisLotAlertPage({ params }: { params?: { id?: string } }) {
  const t = useT()
  const alertId = typeof params?.id === 'string' ? params.id : ''
  const [state, setState] = React.useState<LoadState>({ kind: 'loading' })

  const load = React.useCallback(async () => {
    if (!alertId) {
      setState({ kind: 'not_found' })
      return
    }
    const response = await apiCall<NordisLotAlertView>(`/api/nordis_demo/lot-alerts/${encodeURIComponent(alertId)}`)
    if (response.status === 404) setState({ kind: 'not_found' })
    else if (!response.ok || !response.result) setState({ kind: 'error' })
    else setState({ kind: 'ready', view: response.result })
  }, [alertId])

  React.useEffect(() => {
    void load()
  }, [load])

  useAppEvent('nordis_demo.lot_alert.updated', () => { void load() }, [load])
  useAppEvent('workflows.instance.*', () => { void load() }, [load])
  useAppEvent('agent_orchestrator.*', () => { void load() }, [load])

  if (state.kind === 'loading') return <Page><PageBody><LoadingMessage label={t('nordis_demo.lotAlert.loading', 'Loading lot alert…')} /></PageBody></Page>
  if (state.kind === 'error') return <Page><PageBody><ErrorMessage label={t('nordis_demo.lotAlert.loadError', 'Could not load the lot alert.')} /></PageBody></Page>
  if (state.kind === 'not_found') {
    return (
      <Page>
        <PageBody>
          <RecordNotFoundState
            label={t('nordis_demo.lotAlert.notFound', 'Lot alert not found')}
            backHref="/backend/nordis-demo/lot-alerts"
            backLabel={t('nordis_demo.lotAlerts.title', 'Lot quality alerts')}
          />
        </PageBody>
      </Page>
    )
  }

  const { view } = state
  const step = nextStep(view, t)
  return (
    <Page>
      <PageBody>
        <div className="flex flex-col gap-4" data-testid="nordis-lot-alert">
          <Hero view={view} />
          <NextStepCallout
            tone={step.tone}
            eyebrow={step.eyebrow}
            description={step.description}
            testId="nordis-lot-alert-next-step"
            action={step.showTask && view.pendingTaskId ? (
              <Button asChild size="sm">
                <a href="#nordis-lot-alert-proposals" data-testid="nordis-lot-alert-task">
                  {t('nordis_demo.lotAlert.decide.here', 'Decide on this page')}
                </a>
              </Button>
            ) : undefined}
          />
          <div className="overflow-x-auto rounded-xl border border-border bg-card px-5 py-4">
            <StepIndicator steps={milestoneSteps(view, t)} data-testid="nordis-lot-alert-milestones" />
          </div>
          <StorySection
            step={1}
            testId="nordis-lot-alert-claims"
            title={t('nordis_demo.lotAlert.claims', 'Linked claims')}
            description={t('nordis_demo.lotAlert.sections.claimsDescription', 'Claims on the same production lot that opened this alert.')}
          >
            <LinkedClaims view={view} />
          </StorySection>
          <StorySection
            step={2}
            testId="nordis-lot-alert-summary"
            title={t('nordis_demo.lotAlert.sections.findings', 'What the agents found')}
            description={t('nordis_demo.lotAlert.sections.findingsDescription', 'The lot quality researcher read every linked claim, the lot and the installation weather.')}
          >
            <AgentFindings view={view} />
          </StorySection>
          <StorySection
            step={3}
            id="nordis-lot-alert-proposals"
            testId="nordis-lot-alert-proposals"
            title={t('nordis_demo.lotAlert.sections.proposals', 'Proposals')}
            description={t('nordis_demo.lotAlert.sections.proposalsDescription', 'The actions agent proposed three steps; the quality manager approves or rejects each one here.')}
          >
            {view.actions ? (
              <LotAlertDecisionSection view={view} onDone={() => { void load() }} />
            ) : (
              <p className="text-sm text-muted-foreground">{t('nordis_demo.lotAlert.proposalsPending', 'The actions agent has not proposed anything yet.')}</p>
            )}
          </StorySection>
          <StorySection
            step={4}
            testId="nordis-lot-alert-stock"
            title={t('nordis_demo.lotAlert.sections.stock', 'Stock per warehouse')}
            description={t('nordis_demo.lotAlert.sections.stockDescription', 'Status of this lot in each country warehouse.')}
            aside={isExecuted(view) ? undefined : <LotBlockNowButton view={view} onDone={() => { void load() }} />}
          >
            {view.lotStatuses.length > 0 ? (
              <ul className="flex flex-col divide-y divide-border text-sm">
                {view.lotStatuses.map((entry, index) => (
                  <li key={`${entry.organizationName ?? 'org'}-${index}`} className="flex items-center justify-between gap-2 py-2.5">
                    <span className="font-medium">{entry.organizationName ?? '—'}</span>
                    <NordisStatusBadge kind="lot" value={entry.status} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">{t('nordis_demo.lotAlert.stockEmpty', 'No warehouse holds this lot.')}</p>
            )}
          </StorySection>
        </div>
      </PageBody>
    </Page>
  )
}
