"use client"

import * as React from 'react'
import { CheckCheck, ExternalLink, Lock, Send } from 'lucide-react'
import { Button } from '@open-mercato/ui/primitives/button'
import { Label } from '@open-mercato/ui/primitives/label'
import { Textarea } from '@open-mercato/ui/primitives/textarea'
import { Spinner } from '@open-mercato/ui/primitives/spinner'
import { apiCall } from '@open-mercato/ui/backend/utils/apiCall'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { useGuardedMutation } from '@open-mercato/ui/backend/injection/useGuardedMutation'
import { useConfirmDialog } from '@open-mercato/ui/backend/confirm-dialog'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { LOT_ALERT_DECISION_KEYS, type LotAlertDecisionKey, type NordisLotAlertView } from '../../data/validators'
import { isDraftComplete, isLotOnHoldEverywhere, isTaskInAnotherOrganization } from '../../lib/lotAlertDecision'
import {
  canTakeTask,
  completeWorkflowTask,
  failureMessage,
  loadTaskAccess,
  takeWorkflowTask,
  type TaskAccess,
} from '../workflowTask'
import { LotAlertProposals, type LotAlertDecisionDraft } from './LotAlertProposals'

const DECISION_CONTEXT_ID = 'nordis_demo:lot-alert-decision'
const BLOCK_CONTEXT_ID = 'nordis_demo:lot-alert-block'

export function LotAlertDecisionSection({ view, onDone }: { view: NordisLotAlertView; onDone: () => void }) {
  const t = useT()
  const taskId = view.pendingTaskId
  const [draft, setDraft] = React.useState<LotAlertDecisionDraft>({})
  const [comments, setComments] = React.useState('')
  const [access, setAccess] = React.useState<TaskAccess | null>(null)
  const [accessLoaded, setAccessLoaded] = React.useState(false)
  const [submitting, setSubmitting] = React.useState(false)
  const { runMutation, retryLastMutation } = useGuardedMutation({ contextId: DECISION_CONTEXT_ID })
  const otherOrganization = isTaskInAnotherOrganization(view)
  const commentsId = React.useId()

  React.useEffect(() => {
    setDraft({})
    setComments('')
    setAccess(null)
    setAccessLoaded(false)
    if (!taskId || otherOrganization) return
    let active = true
    void loadTaskAccess(taskId).then((next) => {
      if (!active) return
      setAccess(next)
      setAccessLoaded(true)
    })
    return () => { active = false }
  }, [otherOrganization, taskId])

  const decidable = !!taskId && !otherOrganization && accessLoaded && canTakeTask(access, view.viewerUserId)
  const decidedCount = LOT_ALERT_DECISION_KEYS.filter((key) => draft[key]).length
  const complete = isDraftComplete(draft)

  const submit = React.useCallback(async () => {
    if (!taskId || !access || !isDraftComplete(draft)) return
    setSubmitting(true)
    try {
      const formData: Record<string, string> = { ...draft }
      if (comments.trim().length > 0) formData.comments = comments.trim()
      await runMutation({
        operation: async () => {
          await takeWorkflowTask({
            taskId,
            access,
            viewerUserId: view.viewerUserId,
            claimFailedMessage: t('nordis_demo.claimInsight.act.claimFailed', 'Could not take the task.'),
            notAllowedMessage: t('nordis_demo.claimInsight.act.notAllowed', 'You cannot decide this task.'),
          })
          return completeWorkflowTask({
            taskId,
            formData,
            comments: comments.trim() || undefined,
            failedMessage: t('nordis_demo.claimInsight.act.failed', 'Could not record the decision.'),
          })
        },
        context: { formId: DECISION_CONTEXT_ID, resourceKind: 'workflows.user_task', retryLastMutation },
        mutationPayload: { taskId, decisions: draft },
      })
      flash(t('nordis_demo.lotAlert.decide.saved', 'QA decision saved. The workflow is applying it.'), 'success')
      onDone()
    } catch (error) {
      flash(error instanceof Error ? error.message : t('nordis_demo.claimInsight.act.failed', 'Could not record the decision.'), 'error')
      const next = await loadTaskAccess(taskId)
      setAccess(next)
    } finally {
      setSubmitting(false)
    }
  }, [access, comments, draft, onDone, retryLastMutation, runMutation, t, taskId, view.viewerUserId])

  if (!view.actions) return null

  const control = decidable
    ? {
        draft,
        disabled: submitting,
        onChange: (key: LotAlertDecisionKey, verdict: 'approve' | 'reject') => setDraft((current) => ({ ...current, [key]: verdict })),
      }
    : undefined

  return (
    <div className="flex flex-col gap-4">
      <LotAlertProposals actions={view.actions} decisions={view.decisions} control={control} />
      {taskId ? (
        <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted/40 p-4" id="nordis-lot-alert-decision" data-testid="nordis-lot-alert-decision">
          {otherOrganization ? (
            <p className="text-sm text-muted-foreground" data-testid="nordis-lot-alert-decision-other-org">
              {t('nordis_demo.lotAlert.decide.otherOrg', 'The QA decision task belongs to {organization}. Switch the organization in the top bar to decide here.', {
                organization: view.pendingTaskOrganization?.name ?? '—',
              })}
            </p>
          ) : !accessLoaded ? (
            <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
              <Spinner size="sm" />
              {t('nordis_demo.claimInsight.act.loading', 'Checking your permissions…')}
            </span>
          ) : !decidable ? (
            <p className="text-sm text-muted-foreground" data-testid="nordis-lot-alert-decision-not-allowed">
              {t('nordis_demo.lotAlert.decide.notAllowed', 'The quality manager decides these proposals. Sign in as the quality manager to decide here.')}
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium" data-testid="nordis-lot-alert-decision-progress">
                  {t('nordis_demo.lotAlert.decide.progress', '{count} of {total} proposals decided', { count: decidedCount, total: LOT_ALERT_DECISION_KEYS.length })}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={submitting}
                  onClick={() => setDraft(Object.fromEntries(LOT_ALERT_DECISION_KEYS.map((key) => [key, 'approve'])) as LotAlertDecisionDraft)}
                  data-testid="nordis-lot-alert-approve-all"
                >
                  <CheckCheck className="size-4" aria-hidden />
                  {t('nordis_demo.lotAlert.decide.approveAll', 'Approve all')}
                </Button>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={commentsId}>{t('nordis_demo.claimInsight.act.comments', 'Comment (optional)')}</Label>
                <Textarea
                  id={commentsId}
                  rows={2}
                  value={comments}
                  disabled={submitting}
                  onChange={(event) => setComments(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && complete) {
                      event.preventDefault()
                      void submit()
                    }
                  }}
                  placeholder={t('nordis_demo.claimInsight.act.commentsPlaceholder', 'Why you decided this way, visible in the audit log')}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" size="sm" disabled={!complete || submitting} onClick={() => { void submit() }} data-testid="nordis-lot-alert-decision-submit">
                  {submitting ? <Spinner size="sm" /> : <Send className="size-4" aria-hidden />}
                  {submitting
                    ? t('nordis_demo.lotAlert.decide.submitting', 'Saving the decision…')
                    : t('nordis_demo.lotAlert.decide.submit', 'Save the QA decision')}
                </Button>
                {!complete ? (
                  <span className="text-xs text-muted-foreground">
                    {t('nordis_demo.lotAlert.decide.hint', 'Approve or reject each proposal to save.')}
                  </span>
                ) : null}
              </div>
            </>
          )}
          <Button asChild type="button" size="sm" variant="ghost" className="self-start">
            <a href={`/backend/tasks/${taskId}`} data-testid="nordis-lot-alert-decision-task-link">
              <ExternalLink className="size-4" aria-hidden />
              {t('nordis_demo.lotAlert.openTask', 'Open QA decision task')}
            </a>
          </Button>
        </div>
      ) : null}
    </div>
  )
}

export function LotBlockNowButton({ view, onDone }: { view: NordisLotAlertView; onDone: () => void }) {
  const t = useT()
  const [busy, setBusy] = React.useState(false)
  const { confirm, ConfirmDialogElement } = useConfirmDialog()
  const { runMutation, retryLastMutation } = useGuardedMutation({ contextId: BLOCK_CONTEXT_ID })
  const onHold = isLotOnHoldEverywhere(view)

  const block = React.useCallback(async () => {
    const confirmed = await confirm({
      title: t('nordis_demo.lotAlert.block.confirmTitle', 'Put lot {lot} on hold now?', { lot: view.lotNumber }),
      text: t('nordis_demo.lotAlert.block.confirmText', 'The lot goes on hold in every warehouse right away, before the quality decision. Every linked claim gets an internal note. You can release the lot later in WMS.'),
      confirmText: t('nordis_demo.lotAlert.block.confirm', 'Put on hold'),
      variant: 'destructive',
    })
    if (!confirmed) return
    setBusy(true)
    try {
      const result = await runMutation({
        operation: async () => {
          const response = await apiCall<{ lotsBlocked?: number; error?: string }>(`/api/nordis_demo/lot-alerts/${view.alertId}/block`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
          })
          if (!response.ok) throw new Error(failureMessage(response.result, t('nordis_demo.errors.lotBlockFailed', 'Could not put the lot on hold')))
          return response.result
        },
        context: { formId: BLOCK_CONTEXT_ID, resourceKind: 'nordis_demo.lot_alert', retryLastMutation },
        mutationPayload: { alertId: view.alertId },
      })
      const count = typeof result?.lotsBlocked === 'number' ? result.lotsBlocked : 0
      flash(
        count > 0
          ? t('nordis_demo.lotAlert.block.done', 'Lot {lot} is on hold in {count} warehouses.', { lot: view.lotNumber, count })
          : t('nordis_demo.lotAlert.block.alreadyHeld', 'Lot {lot} was already on hold everywhere.', { lot: view.lotNumber }),
        'success',
      )
      onDone()
    } catch (error) {
      flash(error instanceof Error ? error.message : t('nordis_demo.errors.lotBlockFailed', 'Could not put the lot on hold'), 'error')
    } finally {
      setBusy(false)
    }
  }, [confirm, onDone, retryLastMutation, runMutation, t, view.alertId, view.lotNumber])

  if (view.lotStatuses.length === 0) return null
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant={onHold ? 'outline' : 'destructive'}
        disabled={busy || onHold}
        onClick={() => { void block() }}
        data-testid="nordis-lot-alert-block-now"
      >
        {busy ? <Spinner size="sm" /> : <Lock className="size-4" aria-hidden />}
        {onHold
          ? t('nordis_demo.lotAlert.block.onHold', 'On hold everywhere')
          : t('nordis_demo.lotAlert.block.now', 'Put the lot on hold now')}
      </Button>
      {ConfirmDialogElement}
    </>
  )
}
