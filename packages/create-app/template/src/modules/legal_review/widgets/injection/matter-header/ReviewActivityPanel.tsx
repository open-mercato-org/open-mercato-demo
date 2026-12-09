"use client"

import * as React from 'react'
import { AlertTriangle, CheckCircle2, Circle, Sparkles } from 'lucide-react'
import { Spinner } from '@open-mercato/ui/primitives/spinner'
import { useAppEvent } from '@open-mercato/ui/backend/injection/useAppEvent'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import {
  EMPTY_REVIEW_ACTIVITY,
  RUN_PROGRESS_EVENT_ID,
  applyRunProgressEvent,
  buildReviewActivityStages,
  formatElapsed,
  parseRunProgressEvent,
  type ReviewActivityStage,
  type ReviewActivityStageId,
  type ReviewActivityState,
  type ReviewWorkflowPhase,
} from '../../../lib/reviewActivity'

export type ReviewActivityInstance = {
  id: string
  startedAt: string | null
}

const STAGE_LABELS: Record<ReviewActivityStageId, { key: string; fallback: string }> = {
  requested: { key: 'legal_review.activity.stage.requested', fallback: 'Review requested' },
  read_document: { key: 'legal_review.activity.stage.readDocument', fallback: 'Reading the document' },
  read_playbook: { key: 'legal_review.activity.stage.readPlaybook', fallback: 'Loading the review playbook' },
  analyse: { key: 'legal_review.activity.stage.analyse', fallback: 'Checking clauses against the playbook' },
  store_findings: { key: 'legal_review.activity.stage.storeFindings', fallback: 'Saving findings to the document' },
  await_clearance: { key: 'legal_review.activity.stage.awaitClearance', fallback: 'Waiting for lawyer sign-off' },
}

function useElapsed(startedAt: string | null, running: boolean): number {
  const startMs = React.useMemo(() => {
    const parsed = startedAt ? Date.parse(startedAt) : Number.NaN
    return Number.isFinite(parsed) ? parsed : Date.now()
  }, [startedAt])
  const [now, setNow] = React.useState(() => Date.now())
  React.useEffect(() => {
    if (!running) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [running])
  return now - startMs
}

function StageIcon({ state }: { state: ReviewActivityStage['state'] }) {
  if (state === 'done') return <CheckCircle2 className="size-4 text-status-success-icon" aria-hidden="true" />
  if (state === 'active') return <Spinner size="sm" />
  if (state === 'error') return <AlertTriangle className="size-4 text-status-warning-icon" aria-hidden="true" />
  return <Circle className="size-4 text-muted-foreground" aria-hidden="true" />
}

function formatTokens(value: number, locale: string | undefined): string {
  return new Intl.NumberFormat(locale).format(value)
}

export function ReviewActivityPanel({
  instance,
  phase,
  finished,
}: {
  instance: ReviewActivityInstance
  phase: ReviewWorkflowPhase
  finished: boolean
}) {
  const t = useT()
  const [activity, setActivity] = React.useState<ReviewActivityState>(EMPTY_REVIEW_ACTIVITY)
  const instanceId = instance.id

  useAppEvent(RUN_PROGRESS_EVENT_ID, (event) => {
    const parsed = parseRunProgressEvent(event.payload)
    if (!parsed || parsed.workflowInstanceId !== instanceId) return
    setActivity((current) => applyRunProgressEvent(current, parsed))
  }, [instanceId])

  const elapsedMs = useElapsed(instance.startedAt, !finished)
  const stages = buildReviewActivityStages(activity, phase)
  const tokens = activity.inputTokens + activity.outputTokens
  const activeStage = stages.find((stage) => stage.state === 'active')

  const headline = finished
    ? t('legal_review.activity.finished', 'Review finished in {elapsed}', { elapsed: formatElapsed(elapsedMs) })
    : t('legal_review.activity.running', 'Review agent is working · {elapsed}', { elapsed: formatElapsed(elapsedMs) })

  return (
    <div
      className="space-y-3 rounded-md border border-status-info-border bg-status-info-bg px-4 py-3 text-sm text-status-info-text"
      data-testid="legal-review-progress"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {finished ? <CheckCircle2 className="size-4 text-status-success-icon" aria-hidden="true" /> : <Spinner size="sm" />}
        <Sparkles className="size-4" aria-hidden="true" />
        <span className="font-medium">{headline}</span>
        {activity.modelId ? <span className="text-xs opacity-80">{activity.modelId}</span> : null}
        {activity.modelSteps > 0 ? (
          <span className="text-xs opacity-80" data-testid="legal-review-progress-usage">
            {t('legal_review.activity.usage', '{steps} model steps · {tokens} tokens', {
              steps: String(activity.modelSteps),
              tokens: formatTokens(tokens, undefined),
            })}
          </span>
        ) : null}
      </div>
      <ol className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3" data-testid="legal-review-progress-stages">
        {stages.map((stage) => {
          const label = STAGE_LABELS[stage.id]
          return (
            <li
              key={stage.id}
              className={`flex items-center gap-2 ${stage.state === 'pending' ? 'opacity-60' : ''}`}
              data-stage={stage.id}
              data-state={stage.state}
            >
              <StageIcon state={stage.state} />
              <span className={stage.state === 'active' ? 'font-medium' : undefined}>{t(label.key, label.fallback)}</span>
              {stage.detail ? <span className="text-xs opacity-80">· {stage.detail}</span> : null}
            </li>
          )
        })}
      </ol>
      {activeStage?.id === 'analyse' && activity.modelSteps > 0 ? (
        <p className="text-xs opacity-80">
          {t('legal_review.activity.analyseHint', 'The agent is comparing each clause with the playbook rules and drafting findings with suggested wording.')}
        </p>
      ) : null}
      {activity.runId ? (
        <a className="text-xs underline underline-offset-2" href={`/backend/traces/${encodeURIComponent(activity.runId)}`}>
          {t('legal_review.activity.viewTrace', 'View the full agent trace')}
        </a>
      ) : null}
    </div>
  )
}
