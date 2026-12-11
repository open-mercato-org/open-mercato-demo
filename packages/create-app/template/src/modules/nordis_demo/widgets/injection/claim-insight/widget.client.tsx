"use client"

import * as React from 'react'
import { ArrowDown, Bot, ChevronDown, ChevronUp, ExternalLink } from 'lucide-react'
import type { InjectionWidgetComponentProps } from '@open-mercato/shared/modules/widgets/injection'
import { Card, CardContent, CardHeader } from '@open-mercato/ui/primitives/card'
import { Button } from '@open-mercato/ui/primitives/button'
import { IconButton } from '@open-mercato/ui/primitives/icon-button'
import { Skeleton } from '@open-mercato/ui/primitives/skeleton'
import { Spinner } from '@open-mercato/ui/primitives/spinner'
import { ErrorMessage, LoadingMessage } from '@open-mercato/ui/backend/detail'
import { apiCall } from '@open-mercato/ui/backend/utils/apiCall'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { useGuardedMutation } from '@open-mercato/ui/backend/injection/useGuardedMutation'
import { useAppEvent } from '@open-mercato/ui/backend/injection/useAppEvent'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import type { ClaimInsightResponse } from '../../../data/validators'
import { NextStepCallout } from '../../../components/NextStepCallout'
import { NordisStatusBadge } from '../../../components/NordisStatusBadge'
import { agentLabel, statusPresentation } from '../../../components/labels'
import { buildHeroFacts, readClaimIdFromPath, resolveNextStep, type NextStepKind } from './helpers'
import { ClaimDecisionActions } from './ClaimDecisionActions'
import { DecisionCard, EmailPanel, EvidencePanel, GatePanel, MilestoneStepper, ReplyPanel } from './sections'

type TranslateFn = ReturnType<typeof useT>

function ClaimHero({ insight, collapsed, onToggle }: { insight: ClaimInsightResponse; collapsed: boolean; onToggle: () => void }) {
  const t = useT()
  const facts = buildHeroFacts(insight)
  let headline: string
  if (insight.decision) {
    const decision = statusPresentation('decision', insight.decision.proposedStatus)
    headline = t('nordis_demo.claimInsight.hero.proposal', 'Agents propose: {decision} ({confidence}% confidence)', {
      decision: t(decision.label.key, decision.label.fallback),
      confidence: Math.round(insight.decision.confidence * 100),
    })
  } else if (insight.workflow) {
    headline = t('nordis_demo.claimInsight.hero.analysing', 'Agents are analysing the claim')
  } else {
    headline = t('nordis_demo.claimInsight.hero.notStarted', 'AI claim handling has not started yet')
  }
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="flex min-w-0 items-start gap-3">
        <span data-nordis-chamfer="sm" className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-status-info-bg text-status-info-icon">
          <Bot className="size-5" aria-hidden />
        </span>
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {t('nordis_demo.claimInsight.hero.eyebrow', 'AI claim handling')}
            </span>
            {insight.workflow ? <NordisStatusBadge kind="workflow" value={insight.workflow.status} /> : null}
          </div>
          <h2 className="text-lg font-semibold leading-snug" data-testid="nordis-claim-headline">{headline}</h2>
          {facts.length > 0 ? (
            <ul className="flex flex-wrap gap-2">
              {facts.map((fact) => (
                <li key={fact.key} className="inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2.5 py-0.5 text-xs">
                  <span className="text-muted-foreground">{t(fact.labelKey, fact.fallback)}</span>
                  <span className="font-medium">{fact.value}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>
      <div className="flex items-center gap-2">
        <Button asChild variant="outline" size="sm">
          <a href={`/backend/nordis-demo/claims/${insight.claimId}`} data-testid="nordis-claim-audit-link">
            {t('nordis_demo.claimInsight.openAudit', 'Agent traces and audit')}
          </a>
        </Button>
        <IconButton
          type="button"
          variant="outline"
          size="sm"
          onClick={onToggle}
          aria-expanded={!collapsed}
          aria-label={collapsed
            ? t('nordis_demo.claimInsight.expand', 'Expand AI claim handling')
            : t('nordis_demo.claimInsight.collapse', 'Collapse AI claim handling')}
          data-testid="nordis-claim-insight-toggle"
        >
          {collapsed ? <ChevronDown aria-hidden /> : <ChevronUp aria-hidden />}
        </IconButton>
      </div>
    </div>
  )
}

const NEXT_STEP_COPY: Record<Exclude<NextStepKind, 'agents' | 'failed'>, { eyebrow: [string, string]; description: [string, string] }> = {
  not_started: {
    eyebrow: ['nordis_demo.claimInsight.next.notStarted.eyebrow', 'Not started'],
    description: ['nordis_demo.claimInsight.next.notStarted.description', 'The claim was received; the AI process starts when the claim is submitted.'],
  },
  advisor: {
    eyebrow: ['nordis_demo.claimInsight.next.advisor.eyebrow', 'Waiting for the technical advisor'],
    description: ['nordis_demo.claimInsight.next.advisor.description', 'The rule gate needs a technical advisor to approve or reject the proposal.'],
  },
  quality_manager: {
    eyebrow: ['nordis_demo.claimInsight.next.qualityManager.eyebrow', 'Waiting for the quality manager'],
    description: ['nordis_demo.claimInsight.next.qualityManager.description', 'The rule gate needs the quality manager to approve or reject the proposal.'],
  },
  manual_review: {
    eyebrow: ['nordis_demo.claimInsight.next.manualReview.eyebrow', 'Waiting for a manual review'],
    description: ['nordis_demo.claimInsight.next.manualReview.description', 'The gate blocked the proposal twice, so a person decides the status.'],
  },
  remedy_review: {
    eyebrow: ['nordis_demo.claimInsight.next.remedyReview.eyebrow', 'Waiting for the quality manager'],
    description: ['nordis_demo.claimInsight.next.remedyReview.description', 'The proposed remedy needs quality manager approval before it is executed.'],
  },
  reply_approval: {
    eyebrow: ['nordis_demo.claimInsight.next.replyApproval.eyebrow', 'Waiting for reply approval'],
    description: ['nordis_demo.claimInsight.next.replyApproval.description', 'A person reviews the drafted customer reply and remedies before they are sent.'],
  },
  lot_alert: {
    eyebrow: ['nordis_demo.claimInsight.next.lotAlert.eyebrow', 'Waiting for the lot quality decision'],
    description: ['nordis_demo.claimInsight.next.lotAlert.description', 'The lot has an active quality alert, so closure waits for the QA decision.'],
  },
  person: {
    eyebrow: ['nordis_demo.claimInsight.next.person.eyebrow', 'Waiting for a person'],
    description: ['nordis_demo.claimInsight.next.person.description', 'The process is paused until someone completes the open task.'],
  },
  completed: {
    eyebrow: ['nordis_demo.claimInsight.next.completed.eyebrow', 'Completed'],
    description: ['nordis_demo.claimInsight.next.completed.description', 'The claim was handled end to end. Nothing left to do.'],
  },
  cancelled: {
    eyebrow: ['nordis_demo.claimInsight.next.cancelled.eyebrow', 'Cancelled'],
    description: ['nordis_demo.claimInsight.next.cancelled.description', 'The claim handling process was cancelled.'],
  },
}

const NEXT_STEP_ACTION: Partial<Record<NextStepKind, [string, string]>> = {
  advisor: ['nordis_demo.claimInsight.next.openInbox', 'Open work inbox'],
  quality_manager: ['nordis_demo.claimInsight.next.openInbox', 'Open work inbox'],
  manual_review: ['nordis_demo.claimInsight.next.openInbox', 'Open work inbox'],
  remedy_review: ['nordis_demo.claimInsight.next.openInbox', 'Open work inbox'],
  person: ['nordis_demo.claimInsight.next.openInbox', 'Open work inbox'],
  reply_approval: ['nordis_demo.claimInsight.next.openCaseload', 'Open proposals to review'],
  lot_alert: ['nordis_demo.claimInsight.next.openLotAlerts', 'Open lot alerts'],
}

function agentsDescription(t: TranslateFn, agentId: string | null): React.ReactNode {
  const text = agentId
    ? t('nordis_demo.claimInsight.next.agents.descriptionAgent', '{agent} is working on the claim. This page updates by itself.', {
        agent: t(agentLabel(agentId).key, agentLabel(agentId).fallback),
      })
    : t('nordis_demo.claimInsight.next.agents.description', 'The agents are working on the claim. This page updates by itself.')
  return (
    <span className="inline-flex items-center gap-2">
      <Spinner size="sm" />
      {text}
    </span>
  )
}

const REPLY_SECTION_ID = 'nordis-claim-reply-section'

function isReplyApproval(insight: ClaimInsightResponse): boolean {
  return insight.replyStatus === 'pending' && !!insight.replyProposalId
}

function scrollToReply() {
  document.getElementById(REPLY_SECTION_ID)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function ClaimNextStep({ insight, retrying, onRetry }: { insight: ClaimInsightResponse; retrying: boolean; onRetry: () => void }) {
  const t = useT()
  const next = resolveNextStep(insight)
  if (next.kind === 'failed') {
    return (
      <NextStepCallout
        tone="error"
        testId="nordis-claim-step-failed"
        eyebrow={t('nordis_demo.claimInsight.retry.title', 'A processing step failed')}
        description={t('nordis_demo.claimInsight.retry.description', 'Usually the AI provider could not be reached. Retry runs the failed step again.')}
        action={
          <Button type="button" variant="outline" size="sm" disabled={retrying} onClick={onRetry}>
            {retrying ? t('nordis_demo.claimInsight.retry.running', 'Restarting…') : t('nordis_demo.claimInsight.retry.action', 'Retry')}
          </Button>
        }
      />
    )
  }
  if (next.kind === 'agents') {
    return (
      <NextStepCallout
        tone="info"
        testId="nordis-claim-next-step"
        eyebrow={t('nordis_demo.claimInsight.next.agents.eyebrow', 'Waiting for the agents')}
        description={agentsDescription(t, next.agentId)}
      />
    )
  }
  if (next.kind === 'completed') return null
  const copy = NEXT_STEP_COPY[next.kind]
  const replyMode = isReplyApproval(insight)
  const decidedHere = !!insight.openTask || replyMode
  const action = decidedHere ? undefined : NEXT_STEP_ACTION[next.kind]
  return (
    <NextStepCallout
      tone={next.tone}
      testId="nordis-claim-next-step"
      eyebrow={t(copy.eyebrow[0], copy.eyebrow[1])}
      description={t(copy.description[0], copy.description[1])}
      action={
        replyMode ? (
          <Button type="button" size="sm" variant="outline" onClick={scrollToReply} data-testid="nordis-claim-goto-reply">
            {t('nordis_demo.claimInsight.next.gotoReply', 'Review the reply draft')}
            <ArrowDown className="ml-1 size-3.5" aria-hidden />
          </Button>
        ) : action && next.href ? (
          <Button asChild variant="outline" size="sm">
            <a href={next.href}>
              {t(action[0], action[1])}
              <ExternalLink className="ml-1 size-3.5" aria-hidden />
            </a>
          </Button>
        ) : undefined
      }
    />
  )
}

function ClaimInsightSkeleton({ label }: { label: string }) {
  return (
    <Card className="mb-4" data-testid="nordis-claim-insight-loading" aria-label={label}>
      <CardContent className="flex flex-col gap-4 pt-6">
        <div className="flex items-center gap-3">
          <Skeleton shape="rect" className="size-10 rounded-lg" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton shape="text" className="w-32" />
            <Skeleton shape="text" className="w-2/3" />
          </div>
        </div>
        <Skeleton shape="rect" className="h-14 w-full" />
        <Skeleton shape="rect" className="h-12 w-full" />
      </CardContent>
    </Card>
  )
}

type OrganizationMismatchBody = { code?: string; organizationId?: string }

const CLAIM_RETRY_CONTEXT_ID = 'nordis_demo:claim-retry'

const AGENT_POLL_INTERVAL_MS = 4000

const COLLAPSED_STORAGE_KEY = 'nordis_demo.claimInsight.collapsed'

const ORGANIZATION_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30

function readMismatchOrganizationId(status: number, body: unknown): string | null {
  if (status !== 409 || !body || typeof body !== 'object') return null
  const record = body as OrganizationMismatchBody
  if (record.code !== 'organization_mismatch' || typeof record.organizationId !== 'string') return null
  return /^[0-9a-f-]{36}$/i.test(record.organizationId) ? record.organizationId : null
}

function switchToOrganization(organizationId: string) {
  document.cookie = `om_selected_org=${encodeURIComponent(organizationId)}; path=/; max-age=${ORGANIZATION_COOKIE_MAX_AGE_SECONDS}; samesite=lax`
  window.location.reload()
}

export default function ClaimInsightWidget({ context }: InjectionWidgetComponentProps<{ path?: string }>) {
  const t = useT()
  const claimId = readClaimIdFromPath(context?.path)
  const [insight, setInsight] = React.useState<ClaimInsightResponse | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [switching, setSwitching] = React.useState(false)
  const [retrying, setRetrying] = React.useState(false)
  const { runMutation, retryLastMutation } = useGuardedMutation({ contextId: CLAIM_RETRY_CONTEXT_ID })
  const [collapsed, setCollapsed] = React.useState(false)

  React.useEffect(() => {
    try {
      setCollapsed(window.localStorage.getItem(COLLAPSED_STORAGE_KEY) === '1')
    } catch {
      setCollapsed(false)
    }
  }, [])

  const toggleCollapsed = React.useCallback(() => {
    setCollapsed((current) => {
      const next = !current
      try {
        window.localStorage.setItem(COLLAPSED_STORAGE_KEY, next ? '1' : '0')
      } catch {
        return next
      }
      return next
    })
  }, [])

  const load = React.useCallback(async () => {
    if (!claimId) return
    try {
      const response = await apiCall<ClaimInsightResponse | OrganizationMismatchBody>(`/api/nordis_demo/claims/${claimId}/insight`)
      const mismatchOrganizationId = readMismatchOrganizationId(response.status, response.result)
      if (mismatchOrganizationId) {
        setSwitching(true)
        switchToOrganization(mismatchOrganizationId)
        return
      }
      if (!response.ok || !response.result) throw new Error('[internal] claim insight request failed')
      setInsight(response.result as ClaimInsightResponse)
      setError(null)
    } catch {
      setError(t('nordis_demo.claimInsight.loadError', 'Could not load the claim insight.'))
    }
  }, [claimId, t])

  React.useEffect(() => {
    setInsight(null)
    void load()
  }, [load])

  const reload = React.useCallback(() => {
    if (claimId) void load()
  }, [claimId, load])

  const retryFailedStep = React.useCallback(async () => {
    if (!claimId) return
    setRetrying(true)
    const payload = { claimId }
    try {
      await runMutation({
        operation: async () => {
          const response = await apiCall<{ retried: number }>(`/api/nordis_demo/claims/${claimId}/retry`, { method: 'POST' })
          if (!response.ok) throw new Error('[internal] claim retry request failed')
          return response.result
        },
        context: { formId: CLAIM_RETRY_CONTEXT_ID, resourceKind: 'nordis_demo.claim_workflow', retryLastMutation },
        mutationPayload: payload,
      })
      flash(t('nordis_demo.claimInsight.retry.done', 'The failed step was restarted.'), 'success')
      await load()
    } catch {
      flash(t('nordis_demo.claimInsight.retry.error', 'Could not restart the failed step.'), 'error')
    } finally {
      setRetrying(false)
    }
  }, [claimId, load, retryLastMutation, runMutation, t])

  const agentsWorking = insight ? resolveNextStep(insight).kind === 'agents' : false
  React.useEffect(() => {
    if (!agentsWorking) return
    const timer = window.setInterval(reload, AGENT_POLL_INTERVAL_MS)
    return () => window.clearInterval(timer)
  }, [agentsWorking, reload])

  useAppEvent('workflows.instance.*', reload, [reload])
  useAppEvent('agent_orchestrator.*', reload, [reload])
  useAppEvent('warranty_claims.claim.*', reload, [reload])

  if (!claimId) return null
  if (switching) return <LoadingMessage label={t('nordis_demo.claimInsight.switchingOrganization', 'This claim belongs to another company. Switching to it…')} />
  if (error) return <ErrorMessage label={error} />
  if (!insight) return <ClaimInsightSkeleton label={t('nordis_demo.claimInsight.loading', 'Loading claim insight…')} />
  if (!insight.workflow && !insight.email) return null

  return (
    <Card className="mb-4" data-testid="nordis-claim-insight">
      <CardHeader className="gap-4">
        <ClaimHero insight={insight} collapsed={collapsed} onToggle={toggleCollapsed} />
        {collapsed ? null : (
          <>
            <ClaimNextStep insight={insight} retrying={retrying} onRetry={() => { void retryFailedStep() }} />
            {isReplyApproval(insight) ? null : <ClaimDecisionActions insight={insight} onDone={reload} />}
            {insight.workflow ? <MilestoneStepper insight={insight} /> : null}
          </>
        )}
      </CardHeader>
      {collapsed ? null : (
      <CardContent className="flex flex-col gap-6">
        {insight.workflow ? (
          <>
            <div className="grid gap-4 lg:grid-cols-2">
              <DecisionCard insight={insight} />
              <GatePanel insight={insight} />
            </div>
            <EvidencePanel insight={insight} />
          </>
        ) : null}
        <ReplyPanel
          insight={insight}
          sectionId={REPLY_SECTION_ID}
          editable={isReplyApproval(insight)}
          renderActions={isReplyApproval(insight)
            ? (replyEdit, replyBlocked) => <ClaimDecisionActions insight={insight} onDone={reload} replyEdit={replyEdit} replyBlocked={replyBlocked} />
            : undefined}
        />
        <EmailPanel insight={insight} />
      </CardContent>
      )}
    </Card>
  )
}
