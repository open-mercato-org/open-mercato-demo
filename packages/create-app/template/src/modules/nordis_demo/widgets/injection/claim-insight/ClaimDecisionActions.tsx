"use client"

import * as React from 'react'
import { Check, ExternalLink, UserRound, X } from 'lucide-react'
import { Button } from '@open-mercato/ui/primitives/button'
import { Label } from '@open-mercato/ui/primitives/label'
import { Textarea } from '@open-mercato/ui/primitives/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@open-mercato/ui/primitives/select'
import { Spinner } from '@open-mercato/ui/primitives/spinner'
import { apiCall } from '@open-mercato/ui/backend/utils/apiCall'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { useGuardedMutation } from '@open-mercato/ui/backend/injection/useGuardedMutation'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { NORDIS_PROPOSED_STATUSES, type ClaimInsightResponse, type ClaimReplyEdit } from '../../../data/validators'
import { statusPresentation } from '../../../components/labels'
import {
  canTakeTask,
  completeWorkflowTask,
  failureMessage,
  loadTaskAccess,
  takeWorkflowTask,
  type TaskAccess,
} from '../../../components/workflowTask'

type Verdict = 'approve' | 'reject'

const DECISION_CONTEXT_ID = 'nordis_demo:claim-decision'

const STEP_ROLE: Record<string, [string, string]> = {
  advisor_review: ['nordis_demo.claimInsight.act.roles.advisor', 'technical advisor'],
  qm_review: ['nordis_demo.claimInsight.act.roles.qualityManager', 'quality manager'],
  remedy_qm_review: ['nordis_demo.claimInsight.act.roles.qualityManager', 'quality manager'],
  manual_review: ['nordis_demo.claimInsight.act.roles.reviewer', 'reviewer'],
}

const STEP_QUESTION: Record<string, [string, string]> = {
  advisor_review: ['nordis_demo.claimInsight.act.question.decision', 'Do you accept the agents’ proposal?'],
  qm_review: ['nordis_demo.claimInsight.act.question.decision', 'Do you accept the agents’ proposal?'],
  remedy_qm_review: ['nordis_demo.claimInsight.act.question.remedy', 'Do you approve the proposed remedy?'],
  manual_review: ['nordis_demo.claimInsight.act.question.manual', 'Choose the claim status and confirm it.'],
}

function buildTaskFormData(stepId: string | null, verdict: Verdict, manualStatus: string, comments: string): Record<string, string> {
  const formData: Record<string, string> = stepId === 'remedy_qm_review' ? { remedyApproval: verdict } : { approval: verdict }
  if (stepId === 'manual_review') formData.manualStatus = manualStatus
  if (comments.trim().length > 0) formData.comments = comments.trim()
  return formData
}

export function ClaimDecisionActions({
  insight,
  onDone,
  replyEdit = null,
  replyBlocked = false,
}: {
  insight: ClaimInsightResponse
  onDone: () => void
  replyEdit?: ClaimReplyEdit | null
  replyBlocked?: boolean
}) {
  const t = useT()
  const replyProposalId = insight.replyStatus === 'pending' ? insight.replyProposalId ?? null : null
  const task = replyProposalId ? null : insight.openTask ?? null
  const [access, setAccess] = React.useState<TaskAccess | null>(null)
  const [accessLoaded, setAccessLoaded] = React.useState(false)
  const [comments, setComments] = React.useState('')
  const [manualStatus, setManualStatus] = React.useState<string>(insight.decision?.proposedStatus ?? 'need_more_info')
  const [submitting, setSubmitting] = React.useState<Verdict | null>(null)
  const { runMutation, retryLastMutation } = useGuardedMutation({ contextId: DECISION_CONTEXT_ID })

  const taskId = task?.id ?? null

  const loadAccess = React.useCallback(async (): Promise<TaskAccess | null> => {
    if (!taskId) return null
    const next = await loadTaskAccess(taskId)
    setAccess(next)
    setAccessLoaded(true)
    return next
  }, [taskId])

  React.useEffect(() => {
    setAccess(null)
    setAccessLoaded(false)
    if (taskId) void loadAccess()
  }, [loadAccess, taskId])

  const takeTask = React.useCallback(async (current: TaskAccess): Promise<void> => {
    if (!taskId) return
    await takeWorkflowTask({
      taskId,
      access: current,
      viewerUserId: insight.viewerUserId,
      claimFailedMessage: t('nordis_demo.claimInsight.act.claimFailed', 'Could not take the task.'),
      notAllowedMessage: t('nordis_demo.claimInsight.act.notAllowed', 'You cannot decide this task.'),
    })
  }, [insight.viewerUserId, t, taskId])

  const decide = React.useCallback(async (verdict: Verdict) => {
    setSubmitting(verdict)
    try {
      if (task && access) {
        const formData = buildTaskFormData(task.stepId, verdict, manualStatus, comments)
        await runMutation({
          operation: async () => {
            await takeTask(access)
            return completeWorkflowTask({
              taskId: task.id,
              formData,
              comments: comments.trim() || undefined,
              failedMessage: t('nordis_demo.claimInsight.act.failed', 'Could not record the decision.'),
            })
          },
          context: { formId: DECISION_CONTEXT_ID, resourceKind: 'workflows.user_task', retryLastMutation },
          mutationPayload: { taskId: task.id, verdict },
        })
      } else if (replyProposalId) {
        const payload = {
          verdict,
          reason: comments.trim() || undefined,
          ...(verdict === 'approve' && replyEdit ? { reply: replyEdit } : {}),
        }
        await runMutation({
          operation: async () => {
            const response = await apiCall(`/api/nordis_demo/claims/${insight.claimId}/reply-decision`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
            })
            if (!response.ok) throw new Error(failureMessage(response.result, t('nordis_demo.claimInsight.act.failed', 'Could not record the decision.')))
            return response.result
          },
          context: { formId: DECISION_CONTEXT_ID, resourceKind: 'agent_orchestrator.proposal', retryLastMutation },
          mutationPayload: { claimId: insight.claimId, ...payload },
        })
      } else {
        return
      }
      flash(
        verdict === 'approve'
          ? replyEdit && replyProposalId
            ? t('nordis_demo.claimInsight.act.approvedEdited', 'Approved with your changes. The process continues.')
            : t('nordis_demo.claimInsight.act.approved', 'Approved. The process continues.')
          : t('nordis_demo.claimInsight.act.rejected', 'Rejected. The process continues.'),
        'success',
      )
      setComments('')
      onDone()
    } catch (err) {
      flash(err instanceof Error && !err.message.startsWith('[internal]') ? err.message : t('nordis_demo.claimInsight.act.failed', 'Could not record the decision.'), 'error')
      if (task) void loadAccess()
    } finally {
      setSubmitting(null)
    }
  }, [access, comments, insight.claimId, loadAccess, manualStatus, onDone, replyEdit, replyProposalId, retryLastMutation, runMutation, t, takeTask, task])

  if (!task && !replyProposalId) return null

  const stepId = task?.stepId ?? null
  const role = stepId ? STEP_ROLE[stepId] : undefined
  const question = replyProposalId
    ? t('nordis_demo.claimInsight.act.question.reply', 'Send the drafted reply and execute the remedies?')
    : stepId && STEP_QUESTION[stepId]
      ? t(STEP_QUESTION[stepId][0], STEP_QUESTION[stepId][1])
      : t('nordis_demo.claimInsight.act.question.decision', 'Do you accept the agents’ proposal?')
  const canAct = replyProposalId !== null || canTakeTask(access, insight.viewerUserId)
  const busy = submitting !== null
  const commentsId = `nordis-decision-comments-${insight.claimId}`

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-background p-4" data-testid="nordis-claim-decision-actions">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <p className="text-sm font-semibold">{question}</p>
          {role ? (
            <p className="inline-flex items-center gap-1 text-xs text-muted-foreground">
              <UserRound className="size-3.5" aria-hidden />
              {t('nordis_demo.claimInsight.act.asRole', 'Decision of the {role}', { role: t(role[0], role[1]) })}
            </p>
          ) : null}
        </div>
        {task ? (
          <Button asChild variant="ghost" size="sm">
            <a href={`/backend/tasks/${task.id}`}>
              {t('nordis_demo.claimInsight.act.openTask', 'Open the task')}
              <ExternalLink className="ml-1 size-3.5" aria-hidden />
            </a>
          </Button>
        ) : null}
      </div>
      {task && !accessLoaded ? (
        <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner size="sm" />
          {t('nordis_demo.claimInsight.act.loading', 'Checking your permissions…')}
        </span>
      ) : !canAct ? (
        <p className="text-sm text-muted-foreground" data-testid="nordis-claim-decision-not-allowed">
          {t('nordis_demo.claimInsight.act.notAllowedHint', 'Another person decides this step. Sign in as the {role} to decide.', {
            role: role ? t(role[0], role[1]) : t('nordis_demo.claimInsight.act.roles.reviewer', 'reviewer'),
          })}
        </p>
      ) : (
        <>
          {stepId === 'manual_review' ? (
            <div className="flex flex-col gap-1.5">
              <Label>{t('nordis_demo.claimInsight.act.manualStatus', 'Claim status')}</Label>
              <Select value={manualStatus} onValueChange={setManualStatus} disabled={busy}>
                <SelectTrigger className="sm:max-w-xs" data-testid="nordis-claim-decision-status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {NORDIS_PROPOSED_STATUSES.map((status) => {
                    const label = statusPresentation('decision', status).label
                    return (
                      <SelectItem key={status} value={status}>
                        {t(label.key, label.fallback)}
                      </SelectItem>
                    )
                  })}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={commentsId}>{t('nordis_demo.claimInsight.act.comments', 'Comment (optional)')}</Label>
            <Textarea
              id={commentsId}
              rows={2}
              value={comments}
              disabled={busy}
              onChange={(event) => setComments(event.target.value)}
              placeholder={t('nordis_demo.claimInsight.act.commentsPlaceholder', 'Why you decided this way, visible in the audit log')}
            />
          </div>
          {replyBlocked && replyProposalId ? (
            <p className="text-sm text-status-warning-text" data-testid="nordis-claim-decision-reply-incomplete">
              {t('nordis_demo.claimInsight.act.replyIncomplete', 'Fill in the subject and message in both languages before you approve.')}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" disabled={busy || replyBlocked} onClick={() => { void decide('approve') }} data-testid="nordis-claim-decision-approve">
              {submitting === 'approve' ? <Spinner size="sm" /> : <Check className="size-4" aria-hidden />}
              {stepId === 'manual_review'
                ? t('nordis_demo.claimInsight.act.confirm', 'Confirm the status')
                : replyEdit && replyProposalId
                  ? t('nordis_demo.claimInsight.act.approveEdited', 'Approve with my changes')
                  : t('nordis_demo.claimInsight.act.approve', 'Approve')}
            </Button>
            <Button type="button" size="sm" variant="destructive-outline" disabled={busy} onClick={() => { void decide('reject') }} data-testid="nordis-claim-decision-reject">
              {submitting === 'reject' ? <Spinner size="sm" /> : <X className="size-4" aria-hidden />}
              {t('nordis_demo.claimInsight.act.reject', 'Reject')}
            </Button>
          </div>
        </>
      )}
    </div>
  )
}
