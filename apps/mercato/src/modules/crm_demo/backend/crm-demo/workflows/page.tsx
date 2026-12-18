"use client"

import * as React from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { ChevronRight, CircleCheck, ExternalLink, Flag, MailOpen, PencilLine, Play, Reply, Sparkles, Workflow } from 'lucide-react'
import { Page, PageBody, PageHeader } from '@open-mercato/ui/backend/Page'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { apiCall, readApiResultOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { useGuardedMutation } from '@open-mercato/ui/backend/injection/useGuardedMutation'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { LoadingMessage, ErrorMessage } from '@open-mercato/ui/backend/detail'
import { Button } from '@open-mercato/ui/primitives/button'
import { Badge } from '@open-mercato/ui/primitives/badge'
import { SegmentedControl, SegmentedControlItem } from '@open-mercato/ui/primitives/segmented-control'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@open-mercato/ui/primitives/select'
import { cn } from '@open-mercato/shared/lib/utils'
import { openDemoDialog, refreshDemoState, toggleAskAi, useDemoState } from '../../../components/demoStore'
import { AppLogo, StepIcon } from '../../../components/suiteIcons'
import {
  EXAMPLE_FIELDS,
  FOLLOW_UP_PREVIEW,
  MISSING_EXAMPLE_COMPANIES,
  type DemoStepInfo,
  type DemoWorkflowKey,
} from '../../../lib/workflowsCatalog'
import type { DemoWorkflowSummary, DemoWorkflowsResponse, SimulateReplyResponse, TeamsPreview, WorkflowPriceExample } from '../../../lib/workflowsView'
import type { OrderDetail, OrderSummary } from '../../../lib/types'

type TabKey = 'active' | 'drafts'
type MutationContext = { formId: string; resourceKind: string; retryLastMutation: () => Promise<boolean> }
type Translate = ReturnType<typeof useT>
type ReplyResult = { replyBody: string | null; teams: SimulateReplyResponse['teams'] }

const FORM_ID = 'crm-demo-workflows'
const moneyFormatter = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' })

function stepText(t: Translate, key: DemoWorkflowKey, step: DemoStepInfo) {
  const base = `crm_demo.workflows.steps.${key}.${step.stepId}`
  return {
    name: t(`${base}.name`, step.name),
    role: t(`${base}.role`, step.role),
    copy: t(`${base}.copy`, step.copy),
  }
}

function Wire() {
  return <div className="mx-auto h-4 w-px bg-border" aria-hidden="true" />
}

function Terminal({ label, icon }: { label: string; icon: 'start' | 'end' }) {
  const Icon = icon === 'start' ? Play : Flag
  return (
    <div className="mx-auto flex w-fit items-center gap-1.5 rounded-full border border-border bg-muted px-3 py-1 text-xs text-muted-foreground">
      <Icon className="size-3" aria-hidden="true" />
      {label}
    </div>
  )
}

function FlowNode({
  workflow,
  stepId,
  selected,
  onSelect,
}: {
  workflow: DemoWorkflowSummary
  stepId: string
  selected: boolean
  onSelect: (stepId: string) => void
}) {
  const t = useT()
  const info = workflow.spec.steps.find((step) => step.stepId === stepId)
  const row = workflow.steps.find((step) => step.stepId === stepId)
  if (!info) return null
  const texts = stepText(t, workflow.key, info)
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={() => onSelect(stepId)}
      className={cn(
        'flex w-full items-center gap-3 rounded-lg border bg-card px-3 py-2.5 text-left text-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:shadow-focus',
        selected ? 'border-foreground' : 'border-border',
      )}
    >
      <StepIcon name={info.icon} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{texts.name}</span>
        <span className="block truncate text-xs text-muted-foreground">{row?.stepType ?? texts.role}</span>
      </span>
    </button>
  )
}

function FlowDiagram({
  workflow,
  selectedStep,
  onSelect,
}: {
  workflow: DemoWorkflowSummary
  selectedStep: string
  onSelect: (stepId: string) => void
}) {
  const t = useT()
  const startLabel = t('crm_demo.workflows.start', 'Start')
  const endLabel = t('crm_demo.workflows.end', 'End')
  const renderChain = (stepIds: string[]) =>
    stepIds.map((stepId, index) => (
      <React.Fragment key={stepId}>
        {index > 0 ? <Wire /> : null}
        <FlowNode workflow={workflow} stepId={stepId} selected={selectedStep === stepId} onSelect={onSelect} />
      </React.Fragment>
    ))
  return (
    <div className="mx-auto flex max-w-xl flex-col">
      <Terminal label={startLabel} icon="start" />
      <Wire />
      {renderChain(workflow.spec.main)}
      {workflow.spec.branches.length ? (
        <>
          <Wire />
          <div className="grid gap-4 border-t border-border pt-4 sm:grid-cols-2">
            {workflow.spec.branches.map((branch) => (
              <div key={branch.key} className="flex flex-col">
                <span className="mb-2 text-center text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  {t(`crm_demo.workflows.branches.${branch.key}`, branch.label)}
                </span>
                {renderChain(branch.steps)}
                {branch.steps.length ? <Wire /> : null}
                <Terminal label={endLabel} icon="end" />
              </div>
            ))}
          </div>
        </>
      ) : (
        <>
          <Wire />
          <Terminal label={endLabel} icon="end" />
        </>
      )}
    </div>
  )
}

function MailSample({ eyebrow, title, children, footer }: { eyebrow?: string; title?: string; children: React.ReactNode; footer?: string }) {
  return (
    <div className="space-y-2 rounded-lg border border-border bg-muted/40 p-4 text-sm">
      {eyebrow ? <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{eyebrow}</div> : null}
      {title ? <div className="font-semibold">{title}</div> : null}
      <div className="whitespace-pre-line">{children}</div>
      {footer ? <div className="text-xs text-muted-foreground">{footer}</div> : null}
    </div>
  )
}

function FieldsExample({ onJump, showJumps }: { onJump: (stepId: string) => void; showJumps: boolean }) {
  const t = useT()
  return (
    <div className="space-y-3">
      <dl className="divide-y divide-border rounded-lg border border-border text-sm">
        {EXAMPLE_FIELDS.map((field) => (
          <div key={field.labelKey} className="flex items-center justify-between px-3 py-2">
            <dt className="text-muted-foreground">{t(field.labelKey, field.label)}</dt>
            <dd className="font-medium">{field.value}</dd>
          </div>
        ))}
      </dl>
      {showJumps ? (
        <div className="flex flex-col gap-1">
          <Button variant="ghost" className="justify-between" onClick={() => onJump('price')}>
            {t('crm_demo.workflows.followComplete', 'Follow complete path')}
            <ChevronRight />
          </Button>
          <Button variant="ghost" className="justify-between" onClick={() => onJump('missing')}>
            {t('crm_demo.workflows.previewMissing', 'Preview missing data draft')}
            <ChevronRight />
          </Button>
        </div>
      ) : null}
    </div>
  )
}

function PriceExample({ example, withReply }: { example: WorkflowPriceExample; withReply: boolean }) {
  const t = useT()
  return (
    <MailSample
      eyebrow={t('crm_demo.workflows.example', 'Example · {company}', { company: example.company })}
      title={t('crm_demo.workflows.beforeVat', '{amount} before VAT', { amount: moneyFormatter.format(example.net) })}
      footer={withReply ? t('crm_demo.workflows.pdfAttached', 'PDF attached · Waiting for approval') : undefined}
    >
      <p>
        {t('crm_demo.workflows.priceSummary', '{quantity} m² of panels · {allowance}% allowance · Delivery to {city}', {
          quantity: example.quantityM2,
          allowance: example.allowancePct,
          city: example.city,
        })}
      </p>
      {withReply ? (
        <p className="mt-2">
          {t(
            'crm_demo.workflows.replyExample',
            'Hi Anna, I’ve attached our proposal for Riverside Yard. We’ve included {allowance}% extra material for cuts.',
            { allowance: example.allowancePct },
          )}
        </p>
      ) : (
        <Link href="/backend/crm-demo/pricing" className="mt-2 inline-flex items-center gap-1 text-sm font-medium underline-offset-4 hover:underline">
          {t('crm_demo.workflows.viewPricing', 'View pricing rules')}
          <ChevronRight className="size-4" aria-hidden="true" />
        </Link>
      )}
    </MailSample>
  )
}

function fallbackMissingText(company: string): string {
  if (company === 'Forma Studio') {
    return 'Hi Eva,\n\nThanks for your enquiry about the workshop. Could you confirm the roof surface area in square metres? I’ll use that to calculate the panel quantities and send a quote including delivery to Delft.\n\nBest,\nAlex Morgan'
  }
  return 'Hi Oliver,\n\nThanks for your enquiry about the two villas. Could you confirm the roof pitch in degrees? I’ll use that to calculate the panel quantities and send a quote including delivery to Haarlem.\n\nBest,\nAlex Morgan'
}

function MissingExample({ orders }: { orders: OrderSummary[] }) {
  const t = useT()
  const [company, setCompany] = React.useState(MISSING_EXAMPLE_COMPANIES[0].company)
  const [details, setDetails] = React.useState<Record<string, OrderDetail | null>>({})
  const order = orders.find((entry) => entry.companyName === company && entry.kind === 'seed') ?? null
  const orderId = order?.id ?? null

  React.useEffect(() => {
    if (!orderId || details[orderId] !== undefined) return
    let cancelled = false
    void apiCall<{ order: OrderDetail }>(`/api/crm_demo/orders/${orderId}`).then((call) => {
      if (cancelled) return
      setDetails((prev) => ({ ...prev, [orderId]: call.ok && call.result ? call.result.order : null }))
    })
    return () => {
      cancelled = true
    }
  }, [details, orderId])

  const detail = orderId ? details[orderId] ?? null : null
  const body = detail?.missingRequest ?? fallbackMissingText(company)
  const subject = detail?.subject ?? order?.subject ?? ''
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <span className="text-xs text-muted-foreground">{t('crm_demo.workflows.exampleRequest', 'Example request')}</span>
        <SegmentedControl value={company} onValueChange={setCompany} aria-label={t('crm_demo.workflows.exampleRequest', 'Example request')}>
          {MISSING_EXAMPLE_COMPANIES.map((entry) => (
            <SegmentedControlItem key={entry.seedKey} value={entry.company}>
              {entry.company} · {t(entry.missingLabelKey, entry.missingLabel)}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      </div>
      <MailSample
        eyebrow={t('crm_demo.workflows.clarificationDraft', 'Clarification draft')}
        title={subject ? `Re: ${subject}` : undefined}
        footer={t('crm_demo.workflows.noQuote', 'Waiting for review · No quote attached')}
      >
        {body}
      </MailSample>
      {orderId ? (
        <Button variant="outline" size="sm" onClick={() => openDemoDialog('request', orderId)}>
          <MailOpen />
          {t('crm_demo.workflows.openRequest', 'Open request')}
        </Button>
      ) : null}
    </div>
  )
}

function TeamsCard({ children }: { children: React.ReactNode }) {
  const t = useT()
  return (
    <div className="space-y-2 rounded-lg border border-border bg-card p-4 text-sm">
      <div className="flex items-center gap-2">
        <AppLogo appId="microsoft-teams" />
        <strong>{t('crm_demo.workflows.teams.channel', 'Sales / Quote replies')}</strong>
      </div>
      {children}
      <div className="text-xs text-muted-foreground">{t('crm_demo.workflows.teams.simulation', 'Simulation only')}</div>
    </div>
  )
}

function MonitorPanel({ orders, teamsConnected }: { orders: OrderSummary[]; teamsConnected: boolean | null }) {
  const t = useT()
  const sent = React.useMemo(
    () => orders.filter((order) => order.step === 'sent').sort((a, b) => b.sequenceNo - a.sequenceNo),
    [orders],
  )
  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  const [results, setResults] = React.useState<Record<string, ReplyResult>>({})
  const [busy, setBusy] = React.useState(false)
  const selected = sent.find((order) => order.id === selectedId) ?? sent[0] ?? null
  const result = selected ? results[selected.id] : undefined

  const { runMutation, retryLastMutation } = useGuardedMutation<MutationContext>({
    contextId: FORM_ID,
    blockedMessage: t('ui.forms.flash.saveBlocked', 'Save blocked by validation'),
  })
  const mutationContext = React.useMemo<MutationContext>(
    () => ({ formId: FORM_ID, resourceKind: 'crm_demo.order', retryLastMutation }),
    [retryLastMutation],
  )

  const simulate = React.useCallback(async () => {
    if (!selected || busy) return
    setBusy(true)
    try {
      const payload = await runMutation({
        operation: () =>
          readApiResultOrThrow<SimulateReplyResponse & { order: OrderDetail }>('/api/crm_demo/workflows/simulate-reply', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ orderId: selected.id }),
          }),
        context: mutationContext,
        mutationPayload: { orderId: selected.id },
      })
      setResults((prev) => ({ ...prev, [selected.id]: { replyBody: payload.order.replyBody, teams: payload.teams } }))
      flash(
        payload.teams.connected
          ? t('crm_demo.workflows.replySimulatedTeams', 'Reply received · Teams notification simulated')
          : t('crm_demo.workflows.replySimulated', 'Reply received · Teams is disconnected'),
        'success',
      )
      void refreshDemoState()
    } catch (err) {
      flash(err instanceof Error && err.message ? err.message : t('crm_demo.workflows.replyError', 'Could not simulate the reply.'), 'error')
    } finally {
      setBusy(false)
    }
  }, [busy, mutationContext, runMutation, selected, t])

  if (!selected) {
    return <p className="text-sm text-muted-foreground">{t('crm_demo.workflows.noSentQuotes', 'No sent quotes yet. Approve a draft in Deals first.')}</p>
  }

  const message: TeamsPreview | null = result?.teams.message ?? null
  const connectedNow = result ? result.teams.connected : teamsConnected

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <span className="text-xs text-muted-foreground">{t('crm_demo.workflows.sentQuote', 'Sent quote')}</span>
        <Select value={selected.id} onValueChange={setSelectedId}>
          <SelectTrigger aria-label={t('crm_demo.workflows.sentQuote', 'Sent quote')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {sent.map((order) => (
              <SelectItem key={order.id} value={order.id}>
                {order.quoteNumber ?? `#${order.orderNumber}`} · {order.companyName}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <Button variant="outline" className="w-full" onClick={() => void simulate()} disabled={busy}>
        <Reply />
        {t('crm_demo.workflows.simulateReply', 'Simulate customer reply')}
      </Button>
      {result?.replyBody ? (
        <MailSample title={`${selected.contactName} · ${selected.quoteNumber ?? ''}`}>{result.replyBody}</MailSample>
      ) : null}
      <TeamsCard>
        {message ? (
          <>
            <strong className="block">{message.title}</strong>
            <p>{message.body}</p>
            <Button variant="link" className="h-auto px-0" onClick={() => openDemoDialog('reply', selected.id)}>
              <MailOpen />
              {t('crm_demo.workflows.openReply', 'Open reply')}
            </Button>
          </>
        ) : connectedNow === false ? (
          <>
            <p>{t('crm_demo.workflows.teams.disconnected', 'Teams is disconnected – no alert. Enable the integration to preview notifications.')}</p>
            <Link href="/backend/crm-demo/integrations" className="inline-flex items-center gap-1 text-sm font-medium underline-offset-4 hover:underline">
              {t('crm_demo.workflows.teams.integrations', 'Integrations')}
              <ChevronRight className="size-4" aria-hidden="true" />
            </Link>
            {result ? (
              <Button variant="link" className="h-auto px-0" onClick={() => openDemoDialog('reply', selected.id)}>
                <MailOpen />
                {t('crm_demo.workflows.openReply', 'Open reply')}
              </Button>
            ) : null}
          </>
        ) : (
          <p>{t('crm_demo.workflows.teams.waiting', 'A Teams alert will appear here when the customer replies to this quote.')}</p>
        )}
      </TeamsCard>
    </div>
  )
}

function StepPanel({
  workflow,
  stepId,
  example,
  orders,
  teamsConnected,
  onJump,
}: {
  workflow: DemoWorkflowSummary
  stepId: string
  example: WorkflowPriceExample
  orders: OrderSummary[]
  teamsConnected: boolean | null
  onJump: (stepId: string) => void
}) {
  const t = useT()
  const info = workflow.spec.steps.find((step) => step.stepId === stepId)
  if (!info) return null
  const texts = stepText(t, workflow.key, info)
  let extra: React.ReactNode = null
  if (info.example === 'fields') extra = <FieldsExample onJump={onJump} showJumps={workflow.key === 'intake'} />
  else if (info.example === 'price') extra = <PriceExample example={example} withReply={false} />
  else if (info.example === 'reply') extra = <PriceExample example={example} withReply />
  else if (info.example === 'missing') extra = <MissingExample orders={orders} />
  else if (info.example === 'monitor') extra = <MonitorPanel orders={orders} teamsConnected={teamsConnected} />
  else if (info.example === 'followUp') {
    extra = (
      <div className="space-y-3">
        <MailSample eyebrow={t('crm_demo.workflows.draftPreview', 'Draft preview')}>
          {t('crm_demo.workflows.followUpPreview', FOLLOW_UP_PREVIEW)}
        </MailSample>
        <Badge variant="outline" className="gap-1">
          <PencilLine className="size-3" aria-hidden="true" />
          {t('crm_demo.workflows.draftOnly', 'Draft only · Not running')}
        </Badge>
      </div>
    )
  }
  return (
    <section aria-live="polite" className="space-y-4 rounded-lg border border-border bg-card p-5">
      <div className="flex items-center gap-3">
        <StepIcon name={info.icon} />
        <div>
          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{texts.role}</div>
          <h3 className="text-base font-semibold">{texts.name}</h3>
        </div>
      </div>
      <p className="text-sm text-muted-foreground">{texts.copy}</p>
      {extra}
    </section>
  )
}

export default function CrmDemoWorkflowsPage() {
  const t = useT()
  const router = useRouter()
  const searchParams = useSearchParams()
  const demoState = useDemoState()
  const tab: TabKey = searchParams?.get('tab') === 'drafts' ? 'drafts' : 'active'
  const [data, setData] = React.useState<DemoWorkflowsResponse | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [selectedKey, setSelectedKey] = React.useState<DemoWorkflowKey | null>(null)
  const [selectedStep, setSelectedStep] = React.useState<string | null>(null)
  const [teamsConnected, setTeamsConnected] = React.useState<boolean | null>(null)
  const draftId = demoState?.workflowDraftId ?? null

  const load = React.useCallback(async () => {
    const call = await apiCall<DemoWorkflowsResponse>('/api/crm_demo/workflows')
    if (!call.ok || !call.result) {
      setError(t('crm_demo.workflows.loadError', 'Could not load the workflows.'))
      return
    }
    setError(null)
    setData(call.result)
  }, [t])

  React.useEffect(() => {
    void load()
  }, [load, draftId])

  React.useEffect(() => {
    if (!demoState) void refreshDemoState()
  }, [demoState])

  React.useEffect(() => {
    let cancelled = false
    void apiCall<{ states: Record<string, string> }>('/api/crm_demo/integrations').then((call) => {
      if (!cancelled && call.ok && call.result) setTeamsConnected(call.result.states['microsoft-teams'] === 'connected')
    })
    return () => {
      cancelled = true
    }
  }, [])

  const list = data ? (tab === 'drafts' ? data.drafts : data.active) : []
  const workflow = list.find((entry) => entry.key === selectedKey) ?? list[0] ?? null
  const stepId = workflow && selectedStep && workflow.spec.steps.some((step) => step.stepId === selectedStep)
    ? selectedStep
    : workflow?.spec.defaultStepId ?? null

  const selectTab = (next: TabKey) => {
    setSelectedKey(null)
    setSelectedStep(null)
    router.replace(next === 'drafts' ? '/backend/crm-demo/workflows?tab=drafts' : '/backend/crm-demo/workflows')
  }

  const selectWorkflow = (key: DemoWorkflowKey) => {
    setSelectedKey(key)
    setSelectedStep(null)
  }

  if (error && !data) {
    return (
      <Page>
        <PageBody>
          <ErrorMessage label={error} />
        </PageBody>
      </Page>
    )
  }
  if (!data) {
    return (
      <Page>
        <PageBody>
          <LoadingMessage label={t('crm_demo.workflows.loading', 'Loading workflows…')} />
        </PageBody>
      </Page>
    )
  }

  const tabs: Array<{ key: TabKey; label: string; count: number }> = [
    { key: 'active', label: t('crm_demo.workflows.tabs.active', 'Active'), count: data.active.length },
    { key: 'drafts', label: t('crm_demo.workflows.tabs.drafts', 'Drafts'), count: data.drafts.length },
  ]

  return (
    <Page>
      <PageHeader
        title={t('crm_demo.workflows.title', 'Workflows')}
        description={t('crm_demo.workflows.description', 'Clickable preview of the real workflow definitions behind the demo.')}
        actions={
          <Button variant="outline" asChild>
            <Link href="/backend/definitions">
              <Workflow />
              {t('crm_demo.workflows.allDefinitions', 'All workflow definitions')}
            </Link>
          </Button>
        }
      />
      <PageBody>
        <div className="space-y-5">
          <div role="tablist" aria-label={t('crm_demo.workflows.title', 'Workflows')} className="flex gap-6 border-b border-border">
            {tabs.map((entry) => (
              <button
                key={entry.key}
                type="button"
                role="tab"
                aria-selected={tab === entry.key}
                onClick={() => selectTab(entry.key)}
                className={cn(
                  '-mb-px flex items-center gap-2 border-b-2 px-1 pb-2 text-sm font-medium transition-colors',
                  tab === entry.key ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
                )}
              >
                {entry.label}
                <span className="rounded-full bg-muted px-2 text-xs text-muted-foreground">{entry.count}</span>
              </button>
            ))}
          </div>

          {!workflow || !stepId ? (
            <div className="flex flex-col items-center gap-3 rounded-lg border border-border bg-card px-6 py-12 text-center">
              <Workflow className="size-8 text-muted-foreground" aria-hidden="true" />
              <h2 className="text-lg font-semibold">{t('crm_demo.workflows.emptyDrafts', 'No draft workflows')}</h2>
              <p className="text-sm text-muted-foreground">
                {t('crm_demo.workflows.emptyDraftsHint', 'Use Ask AI to create a follow-up for unanswered quotes.')}
              </p>
              <Button variant="outline" onClick={() => toggleAskAi(true)}>
                <Sparkles />
                {t('crm_demo.workflows.draftWithAi', 'Draft with Ask AI')}
              </Button>
            </div>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                {list.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    aria-pressed={entry.id === workflow.id}
                    onClick={() => selectWorkflow(entry.key)}
                    className={cn(
                      'flex items-center gap-3 rounded-lg border bg-card p-4 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:shadow-focus',
                      entry.id === workflow.id ? 'border-foreground' : 'border-border',
                    )}
                  >
                    <StepIcon name={entry.spec.icon} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{t(`crm_demo.workflows.defs.${entry.key}.name`, entry.name)}</span>
                      <span className="block text-sm text-muted-foreground">
                        {t(`crm_demo.workflows.defs.${entry.key}.description`, entry.description ?? '')}
                      </span>
                    </span>
                    <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
                  </button>
                ))}
              </div>

              <div className="grid gap-4 lg:grid-cols-3">
                <div className="space-y-4 rounded-lg border border-border bg-card p-5 lg:col-span-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <strong>{t(`crm_demo.workflows.defs.${workflow.key}.name`, workflow.name)}</strong>
                      <Badge variant="outline" className="gap-1">
                        {workflow.lifecycle === 'draft' ? <PencilLine className="size-3" aria-hidden="true" /> : <CircleCheck className="size-3" aria-hidden="true" />}
                        {workflow.lifecycle === 'draft'
                          ? t('crm_demo.workflows.badge.draft', 'Draft')
                          : workflow.enabled
                            ? t('crm_demo.workflows.badge.active', 'Active')
                            : t('crm_demo.workflows.badge.disabled', 'Disabled')}
                      </Badge>
                    </div>
                    <Link href={workflow.editorHref} className="inline-flex items-center gap-1 text-sm font-medium underline-offset-4 hover:underline">
                      {t('crm_demo.workflows.openEditor', 'Open in workflow editor')}
                      <ExternalLink className="size-4" aria-hidden="true" />
                    </Link>
                  </div>
                  <FlowDiagram workflow={workflow} selectedStep={stepId} onSelect={setSelectedStep} />
                  <p className="text-xs text-muted-foreground">
                    {t('crm_demo.workflows.runnerNote', 'Event triggers are disabled. The demo runner executes this flow on the deals board.')}
                  </p>
                </div>
                <StepPanel
                  workflow={workflow}
                  stepId={stepId}
                  example={data.example}
                  orders={demoState?.orders ?? []}
                  teamsConnected={teamsConnected}
                  onJump={setSelectedStep}
                />
              </div>
            </>
          )}
        </div>
      </PageBody>
    </Page>
  )
}
