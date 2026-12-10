"use client"

import * as React from 'react'
import type { InjectionWidgetComponentProps } from '@open-mercato/shared/modules/widgets/injection'
import { Card, CardContent, CardHeader, CardTitle } from '@open-mercato/ui/primitives/card'
import { Badge, type BadgeVariant } from '@open-mercato/ui/primitives/badge'
import { Button } from '@open-mercato/ui/primitives/button'
import { ErrorMessage, LoadingMessage } from '@open-mercato/ui/backend/detail'
import { apiCall } from '@open-mercato/ui/backend/utils/apiCall'
import { Alert, AlertDescription, AlertTitle } from '@open-mercato/ui/primitives/alert'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { useGuardedMutation } from '@open-mercato/ui/backend/injection/useGuardedMutation'
import { useAppEvent } from '@open-mercato/ui/backend/injection/useAppEvent'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import type { ClaimInsightResponse, SelenaGateRoute } from '../../../data/validators'
import { buildEvidenceRows, firedRuleLabelKey, isNavigableSourceRef, readClaimIdFromPath } from './helpers'

const ROUTE_VARIANT: Record<SelenaGateRoute, BadgeVariant> = {
  blocked: 'error',
  quality_manager: 'warning',
  advisor: 'info',
  auto: 'success',
}

function MilestoneBar({ insight }: { insight: ClaimInsightResponse }) {
  const t = useT()
  const nextIndex = insight.milestones.findIndex((milestone) => !milestone.reached)
  return (
    <ol className="flex flex-wrap items-center gap-2" data-testid="selena-claim-milestones">
      {insight.milestones.map((milestone, index) => {
        const state = milestone.reached ? 'reached' : index === nextIndex ? 'current' : 'pending'
        const tone =
          state === 'reached'
            ? 'border-status-success-border bg-status-success-bg text-status-success-text'
            : state === 'current'
              ? 'border-status-info-border bg-status-info-bg text-status-info-text'
              : 'border-border bg-muted text-muted-foreground'
        return (
          <li
            key={milestone.key}
            data-state={state}
            className={`flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium ${tone}`}
          >
            <span>{index + 1}</span>
            <span>{t(`selena_demo.claimInsight.milestones.${milestone.key}`, milestone.label)}</span>
          </li>
        )
      })}
    </ol>
  )
}

function GatePanel({ insight }: { insight: ClaimInsightResponse }) {
  const t = useT()
  if (!insight.decision && !insight.gate && !insight.gateFeedback) {
    return <p className="text-sm text-muted-foreground">{t('selena_demo.claimInsight.gate.empty', 'No proposal yet.')}</p>
  }
  return (
    <div className="flex flex-col gap-3" data-testid="selena-claim-gate">
      {insight.decision ? (
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">
              {t(`selena_demo.claimInsight.status.${insight.decision.proposedStatus}`, insight.decision.proposedStatus)}
            </Badge>
            <span className="text-xs text-muted-foreground">
              {t('selena_demo.claimInsight.gate.confidence', 'Confidence {value}%', { value: Math.round(insight.decision.confidence * 100) })}
            </span>
          </div>
          <p className="text-sm">{insight.decision.rationale}</p>
        </div>
      ) : null}
      {insight.gate ? (
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-muted-foreground">{t('selena_demo.claimInsight.gate.route', 'Route')}</span>
            <Badge variant={ROUTE_VARIANT[insight.gate.route]} dot>
              {t(`selena_demo.claimInsight.gate.routes.${insight.gate.route}`, insight.gate.route)}
            </Badge>
          </div>
          {insight.gate.fired.length > 0 ? (
            <ul className="flex flex-col gap-1">
              {insight.gate.fired.map((rule) => (
                <li key={rule.ruleId} className="flex items-start gap-2 text-sm">
                  <Badge variant="muted" size="sm">{rule.ruleId}</Badge>
                  <span>{t(firedRuleLabelKey(rule), rule.reasonCode)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{t('selena_demo.claimInsight.gate.noRules', 'No gate rule fired.')}</p>
          )}
        </div>
      ) : null}
      {insight.gateFeedback && insight.gateFeedback.ruleIds.length > 0 ? (
        <div className="rounded-md border border-status-warning-border bg-status-warning-bg p-2 text-sm text-status-warning-text">
          {t('selena_demo.claimInsight.gate.blocked', 'The gate blocked proposal attempt {attempt}: {rules}', {
            attempt: insight.gateFeedback.attempt,
            rules: insight.gateFeedback.ruleIds.map((ruleId) => t(`selena_demo.gate.rules.${ruleId}`, ruleId)).join('; '),
          })}
        </div>
      ) : null}
    </div>
  )
}

function EvidencePanel({ insight }: { insight: ClaimInsightResponse }) {
  const t = useT()
  if (!insight.evidence) {
    return <p className="text-sm text-muted-foreground">{t('selena_demo.claimInsight.evidence.empty', 'Evidence is being collected.')}</p>
  }
  const evidence = insight.evidence
  return (
    <div className="flex flex-col gap-3" data-testid="selena-claim-evidence">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
        {buildEvidenceRows(evidence).map((row) => (
          <React.Fragment key={row.key}>
            <dt className="text-muted-foreground">{t(row.labelKey, row.fallback)}</dt>
            <dd>{row.value}</dd>
          </React.Fragment>
        ))}
      </dl>
      {evidence.missingData.length > 0 ? (
        <p className="text-xs text-status-warning-text">
          {t('selena_demo.claimInsight.evidence.missing', 'Missing: {items}', { items: evidence.missingData.join(', ') })}
        </p>
      ) : null}
      <div className="flex flex-col gap-1">
        <span className="text-xs font-medium text-muted-foreground">{t('selena_demo.claimInsight.evidence.sources', 'Sources')}</span>
        <ul className="flex flex-wrap gap-2">
          {evidence.sources.map((source, index) => (
            <li key={`${source.type}-${source.ref}-${index}`}>
              {isNavigableSourceRef(source.ref) ? (
                <Button asChild variant="link" size="sm" className="h-auto p-0">
                  <a href={source.ref} target="_blank" rel="noreferrer">
                    {t(`selena_demo.claimInsight.sourceTypes.${source.type}`, source.type)}
                  </a>
                </Button>
              ) : (
                <Badge variant="muted" size="sm" title={source.ref}>
                  {t(`selena_demo.claimInsight.sourceTypes.${source.type}`, source.type)}: {displaySourceRef(source.type, source.ref)}
                </Badge>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

function EmailPanel({ insight }: { insight: ClaimInsightResponse }) {
  const t = useT()
  if (!insight.email) return null
  return (
    <div className="grid gap-3 md:grid-cols-2" data-testid="selena-claim-email">
      <div className="flex flex-col gap-1">
        <span className="text-xs font-medium text-muted-foreground">
          {t('selena_demo.claimInsight.email.original', 'Original e-mail')}
          {insight.email.language ? ` (${insight.email.language.toUpperCase()})` : ''}
        </span>
        {insight.email.subject ? <p className="text-sm font-medium">{insight.email.subject}</p> : null}
        <p className="whitespace-pre-line text-sm">{insight.email.body}</p>
      </div>
      {insight.translationPl ? (
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-muted-foreground">{t('selena_demo.claimInsight.email.translation', 'Polish translation')}</span>
          <p className="text-sm font-medium">{insight.translationPl.subject}</p>
          <p className="whitespace-pre-line text-sm">{insight.translationPl.body}</p>
        </div>
      ) : null}
    </div>
  )
}

function ReplyPanel({ insight }: { insight: ClaimInsightResponse }) {
  const t = useT()
  if (!insight.reply) return null
  return (
    <div className="flex flex-col gap-2" data-testid="selena-claim-reply">
      <div className="flex items-center gap-2">
        <span className="text-xs font-medium text-muted-foreground">{t('selena_demo.claimInsight.reply.title', 'Customer reply')}</span>
        {insight.replyStatus ? (
          <Badge variant={insight.replyStatus === 'approved' ? 'success' : insight.replyStatus === 'rejected' ? 'error' : 'warning'} size="sm">
            {t(`selena_demo.claimInsight.reply.status.${insight.replyStatus}`, insight.replyStatus)}
          </Badge>
        ) : null}
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <p className="text-sm font-medium">{insight.reply.subject}</p>
          <p className="whitespace-pre-line text-sm">{insight.reply.body}</p>
        </div>
        <div>
          <p className="text-sm font-medium">{insight.reply.translationPl.subject}</p>
          <p className="whitespace-pre-line text-sm">{insight.reply.translationPl.body}</p>
        </div>
      </div>
    </div>
  )
}

function displaySourceRef(type: string, ref: string): string {
  return type === 'weather_mock' ? ref.replace(/^[^:]*:\s*/, '') : ref
}

type OrganizationMismatchBody = { code?: string; organizationId?: string }

const CLAIM_RETRY_CONTEXT_ID = 'selena_demo:claim-retry'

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

  const load = React.useCallback(async () => {
    if (!claimId) return
    try {
      const response = await apiCall<ClaimInsightResponse | OrganizationMismatchBody>(`/api/selena_demo/claims/${claimId}/insight`)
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
      setError(t('selena_demo.claimInsight.loadError', 'Could not load the claim insight.'))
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
          const response = await apiCall<{ retried: number }>(`/api/selena_demo/claims/${claimId}/retry`, { method: 'POST' })
          if (!response.ok) throw new Error('[internal] claim retry request failed')
          return response.result
        },
        context: { formId: CLAIM_RETRY_CONTEXT_ID, resourceKind: 'selena_demo.claim_workflow', retryLastMutation },
        mutationPayload: payload,
      })
      flash(t('selena_demo.claimInsight.retry.done', 'The failed step was restarted.'), 'success')
      await load()
    } catch {
      flash(t('selena_demo.claimInsight.retry.error', 'Could not restart the failed step.'), 'error')
    } finally {
      setRetrying(false)
    }
  }, [claimId, load, retryLastMutation, runMutation, t])

  useAppEvent('workflows.instance.*', reload, [reload])
  useAppEvent('agent_orchestrator.*', reload, [reload])
  useAppEvent('warranty_claims.claim.*', reload, [reload])

  if (!claimId) return null
  if (switching) return <LoadingMessage label={t('selena_demo.claimInsight.switchingOrganization', 'This claim belongs to another company. Switching to it…')} />
  if (error) return <ErrorMessage label={error} />
  if (!insight) return <LoadingMessage label={t('selena_demo.claimInsight.loading', 'Loading claim insight…')} />
  if (!insight.workflow && !insight.email) return null

  return (
    <Card className="mb-4" data-testid="selena-claim-insight">
      <CardHeader className="gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">{t('selena_demo.claimInsight.title', 'Claim handling (AI + gate)')}</CardTitle>
          <Button asChild variant="outline" size="sm">
            <a href={`/backend/selena-demo/claims/${claimId}`} data-testid="selena-claim-audit-link">
              {t('selena_demo.claimInsight.openAudit', 'Agent traces and audit')}
            </a>
          </Button>
        </div>
        <MilestoneBar insight={insight} />
        {insight.workflow?.status === 'FAILED' ? (
          <Alert
            status="error"
            data-testid="selena-claim-step-failed"
            action={
              <Button type="button" variant="outline" size="sm" disabled={retrying} onClick={() => { void retryFailedStep() }}>
                {retrying ? t('selena_demo.claimInsight.retry.running', 'Restarting…') : t('selena_demo.claimInsight.retry.action', 'Retry')}
              </Button>
            }
          >
            <AlertTitle>{t('selena_demo.claimInsight.retry.title', 'A processing step failed')}</AlertTitle>
            <AlertDescription>{t('selena_demo.claimInsight.retry.description', 'Usually the AI provider could not be reached. Retry runs the failed step again.')}</AlertDescription>
          </Alert>
        ) : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <div className="grid gap-6 lg:grid-cols-2">
          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold">{t('selena_demo.claimInsight.gate.title', 'Proposal and gate')}</h3>
            <GatePanel insight={insight} />
          </section>
          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold">{t('selena_demo.claimInsight.evidence.title', 'Evidence')}</h3>
            <EvidencePanel insight={insight} />
          </section>
        </div>
        <ReplyPanel insight={insight} />
        <EmailPanel insight={insight} />
      </CardContent>
    </Card>
  )
}
