"use client"

import * as React from 'react'
import { MessageSquarePlus, Play } from 'lucide-react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { Button } from '@open-mercato/ui/primitives/button'
import { Label } from '@open-mercato/ui/primitives/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@open-mercato/ui/primitives/select'
import { ErrorMessage, LoadingMessage } from '@open-mercato/ui/backend/detail'
import { apiCall, apiCallOrThrow, withScopedApiRequestHeaders } from '@open-mercato/ui/backend/utils/apiCall'
import { buildOptimisticLockHeader, extractOptimisticLockConflict } from '@open-mercato/ui/backend/utils/optimisticLock'
import { useGuardedMutation } from '@open-mercato/ui/backend/injection/useGuardedMutation'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { DRAFT_CHANNELS, DRAFT_RESOURCE_KIND, TOUCH_OUTCOMES, type TouchAction, type TouchOutcome } from '../data/constants'
import { touchDefaultsForDraft } from '../lib/channels'
import { canTransitionOutcome } from '../lib/guards'
import { OutreachStateBadge, TouchOutcomeBadge } from './badges'
import { DraftPanel, type MutationOutcome, type MutationRunner } from './DraftPanel'
import { TouchDialog, nowForInput, type TouchFormValues } from './TouchDialog'
import type { DraftDto, OutreachOverview, TouchDto } from './types'
import { useUserLabels } from './userLabels'

const CONTEXT_ID = 'outreach:workspace'

type GuardContext = {
  formId: string
  resourceKind: string
  resourceId: string
  retryLastMutation: () => Promise<boolean>
}

type ErrorLike = { message?: unknown; code?: unknown; fieldErrors?: unknown }

function readError(err: unknown, fallback: string): { message: string; code?: string; field?: string } {
  const candidate = (err && typeof err === 'object' ? err : {}) as ErrorLike
  const message = typeof candidate.message === 'string' && candidate.message.trim() ? candidate.message : fallback
  const code = typeof candidate.code === 'string' ? candidate.code : undefined
  const fieldErrors = candidate.fieldErrors && typeof candidate.fieldErrors === 'object' ? (candidate.fieldErrors as Record<string, unknown>) : null
  const field = fieldErrors ? Object.keys(fieldErrors)[0] : undefined
  return { message, code, field }
}

function formatDate(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString()
}

function TouchTimeline({
  touches,
  userLabel,
  canAct,
  pendingConnectionTouchId,
  pendingKey,
  onOutcome,
}: {
  touches: TouchDto[]
  userLabel: (id: string | null) => string
  canAct: boolean
  pendingConnectionTouchId: string | null
  pendingKey: string | null
  onOutcome: (touch: TouchDto, outcome: TouchOutcome) => Promise<void>
}) {
  const t = useT()
  const [selected, setSelected] = React.useState<Record<string, string>>({})
  if (touches.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('outreach.timeline.empty', 'No touches logged yet.')}</p>
  }
  return (
    <ol className="space-y-3" data-testid="outreach-timeline">
      {touches.map((touch) => {
        const options = TOUCH_OUTCOMES.filter((outcome) => canTransitionOutcome(touch.action as TouchAction, touch.outcome as TouchOutcome, outcome))
        const blockedByPending = pendingConnectionTouchId !== null && pendingConnectionTouchId !== touch.id
        const choice = selected[touch.id] ?? options[0] ?? ''
        return (
          <li key={touch.id} className="rounded-md border border-border px-3 py-2" data-testid="outreach-touch-row" data-touch-id={touch.id}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium">{t(`outreach.touch.action.${touch.action}`, touch.action)}</span>
                <span className="text-muted-foreground">{t(`outreach.touch.channel.${touch.channel}`, touch.channel)}</span>
                <TouchOutcomeBadge outcome={touch.outcome} />
              </div>
              <span className="text-xs text-muted-foreground">{formatDate(touch.occurredAt)}</span>
            </div>
            <div className="mt-1 flex flex-wrap gap-3 text-xs text-muted-foreground" data-testid="outreach-touch-people">
              <span>
                {t('outreach.timeline.sender', 'Sender')}: <span className="text-foreground">{userLabel(touch.senderUserId)}</span>
              </span>
              <span>
                {t('outreach.timeline.owner', 'Owner')}: <span className="text-foreground">{userLabel(touch.ownerUserId)}</span>
              </span>
              {touch.followUpDueAt && (touch.outcome === 'pending' || touch.outcome === 'no_reply') ? (
                <span>
                  {t('outreach.timeline.followUpDue', 'Follow-up due')}: <span className="text-foreground">{formatDate(touch.followUpDueAt)}</span>
                </span>
              ) : null}
            </div>
            {touch.text ? <p className="mt-2 whitespace-pre-wrap text-sm">{touch.text}</p> : null}
            {touch.note ? <p className="mt-1 text-xs text-muted-foreground">{touch.note}</p> : null}
            {canAct && options.length > 0 && !blockedByPending ? (
              <div className="mt-2 flex flex-wrap items-end gap-2">
                <div className="space-y-1">
                  <Label htmlFor={`outreach-outcome-${touch.id}`} className="text-xs">
                    {t('outreach.timeline.logOutcome', 'Log outcome')}
                  </Label>
                  <Select value={choice} onValueChange={(value) => setSelected((current) => ({ ...current, [touch.id]: value }))}>
                    <SelectTrigger id={`outreach-outcome-${touch.id}`} className="h-8 w-44" data-testid="outreach-outcome-select">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {options.map((outcome) => (
                        <SelectItem key={outcome} value={outcome}>
                          {t(`outreach.touch.outcome.${outcome}`, outcome)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!choice || pendingKey !== null}
                  onClick={() => void onOutcome(touch, choice as TouchOutcome)}
                  data-testid="outreach-outcome-save"
                >
                  {t('outreach.actions.saveOutcome', 'Save outcome')}
                </Button>
              </div>
            ) : null}
          </li>
        )
      })}
    </ol>
  )
}

export function OutreachWorkspace({ prospectId }: { prospectId: string }) {
  const t = useT()
  const [overview, setOverview] = React.useState<OutreachOverview | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [pendingKey, setPendingKey] = React.useState<string | null>(null)
  const [newChannel, setNewChannel] = React.useState<string>('')
  const [touchDialog, setTouchDialog] = React.useState<{ initial: TouchFormValues; title: string } | null>(null)

  const { runMutation, retryLastMutation } = useGuardedMutation<GuardContext>({
    contextId: CONTEXT_ID,
    blockedMessage: t('ui.forms.flash.saveBlocked', 'Save blocked by validation'),
  })

  const load = React.useCallback(async () => {
    try {
      const response = await apiCall<OutreachOverview>(`/api/outreach/prospects/${encodeURIComponent(prospectId)}/overview`)
      if (!response.ok || !response.result) {
        setError(t('outreach.errors.loadFailed', 'Failed to load outreach'))
        return
      }
      setOverview(response.result)
      setError(null)
    } catch {
      setError(t('outreach.errors.loadFailed', 'Failed to load outreach'))
    } finally {
      setLoading(false)
    }
  }, [prospectId, t])

  React.useEffect(() => {
    void load()
  }, [load])

  const userIds = React.useMemo(
    () => [
      overview?.prospect.ownerUserId ?? null,
      overview?.prospect.operatorUserId ?? null,
      ...(overview?.touches ?? []).flatMap((touch) => [touch.senderUserId, touch.ownerUserId]),
    ],
    [overview],
  )
  const userLabels = useUserLabels(userIds)
  const userLabel = React.useCallback((id: string | null) => (id ? userLabels[id] ?? id.slice(0, 8) : '—'), [userLabels])

  const run: MutationRunner = React.useCallback(async (request) => {
    setPendingKey(request.key)
    try {
      const call = await runMutation({
        operation: () =>
          withScopedApiRequestHeaders(buildOptimisticLockHeader(request.updatedAt ?? null), () =>
            apiCallOrThrow<Record<string, unknown>>(request.url, {
              method: request.method,
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify(request.body),
            }),
          ),
        mutationPayload: request.body,
        context: { formId: CONTEXT_ID, resourceKind: DRAFT_RESOURCE_KIND, resourceId: prospectId, retryLastMutation },
      })
      flash(request.successMessage, 'success')
      return { ok: true, result: call.result } satisfies MutationOutcome
    } catch (err) {
      if (extractOptimisticLockConflict(err)) {
        return { ok: false, message: t('outreach.errors.conflict', 'Someone else changed this record. Reload and try again.') } satisfies MutationOutcome
      }
      return { ok: false, ...readError(err, t('outreach.errors.saveFailed', 'Failed to save changes')) } satisfies MutationOutcome
    } finally {
      setPendingKey(null)
      await load()
    }
  }, [load, prospectId, retryLastMutation, runMutation, t])

  if (loading) return <LoadingMessage label={t('outreach.loading', 'Loading outreach…')} />
  if (error || !overview) return <ErrorMessage label={error ?? t('outreach.errors.loadFailed', 'Failed to load outreach')} />

  const { prospect, viewer } = overview
  const canAct = viewer.isOwner || viewer.isOperator
  const blockedReason =
    prospect.outreachState === 'on_hold'
      ? t('outreach.blocked.onHold', 'This prospect is on hold after unanswered messages. Resume before drafting again.')
      : overview.pendingConnectionTouchId
        ? t('outreach.blocked.connectionPending', 'A connection request is pending. Log its outcome first; drafts and follow-ups are disabled.')
        : null
  const activeDrafts = overview.drafts.filter((draft) => draft.status === 'pending_approval' || draft.status === 'approved')
  const channelChoices = overview.allowedChannels.length > 0 ? overview.allowedChannels : [...DRAFT_CHANNELS]
  const selectedChannel = newChannel || overview.suggestedChannel || channelChoices[0]
  const hasActiveForChannel = activeDrafts.some((draft) => draft.channel === selectedChannel)

  const openLogAsSent = (draft: DraftDto) => {
    const defaults = touchDefaultsForDraft(draft.channel)
    setTouchDialog({
      title: t('outreach.touchDialog.logAsSentTitle', 'Log as sent'),
      initial: {
        channel: defaults.channel,
        action: defaults.action,
        outcome: 'pending',
        occurredAt: nowForInput(),
        text: [draft.subject, draft.body].filter((part): part is string => !!part).join('\n\n'),
        note: '',
        draftId: draft.id,
      },
    })
  }

  const openLogTouch = () => {
    setTouchDialog({
      title: t('outreach.touchDialog.title', 'Log a touch'),
      initial: { channel: 'linkedin', action: 'message', outcome: 'pending', occurredAt: nowForInput(), text: '', note: '', draftId: null },
    })
  }

  const submitTouch = async (values: TouchFormValues): Promise<string | null> => {
    const draft = values.draftId ? overview.drafts.find((entry) => entry.id === values.draftId) ?? null : null
    const occurredAt = values.occurredAt ? new Date(values.occurredAt) : new Date()
    const outcome = await run({
      key: 'touch',
      method: 'POST',
      url: '/api/outreach/touches',
      body: {
        prospectId: prospect.id,
        draftId: values.draftId,
        channel: values.channel,
        action: values.action,
        outcome: values.outcome,
        occurredAt: Number.isNaN(occurredAt.getTime()) ? new Date().toISOString() : occurredAt.toISOString(),
        text: values.text || null,
        note: values.note || null,
      },
      updatedAt: draft?.updatedAt ?? null,
      successMessage: t('outreach.flash.touchLogged', 'Touch logged'),
    })
    return outcome.ok ? null : outcome.message
  }

  const recordOutcome = async (touch: TouchDto, outcome: TouchOutcome) => {
    const result = await run({
      key: `outcome:${touch.id}`,
      method: 'POST',
      url: `/api/outreach/touches/${encodeURIComponent(touch.id)}/outcome`,
      body: { outcome },
      updatedAt: touch.updatedAt,
      successMessage: t('outreach.flash.outcomeSaved', 'Outcome saved'),
    })
    if (!result.ok) flash(result.message, 'error')
  }

  const resume = async () => {
    const result = await run({
      key: 'resume',
      method: 'POST',
      url: `/api/outreach/prospects/${encodeURIComponent(prospect.id)}/resume`,
      body: {},
      successMessage: t('outreach.flash.resumed', 'Outreach resumed'),
    })
    if (!result.ok) flash(result.message, 'error')
  }

  return (
    <div className="space-y-4" data-testid="outreach-workspace" data-prospect-id={prospect.id}>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-4">
        <div className="space-y-1">
          <div className="text-base font-semibold">{prospect.personName ?? t('outreach.unknownPerson', 'Unknown person')}</div>
          <div className="text-sm text-muted-foreground">{prospect.companyName ?? '—'}</div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            <OutreachStateBadge state={prospect.outreachState} />
            <span>
              {t('outreach.header.owner', 'Owner')}: <span className="text-foreground">{userLabel(prospect.ownerUserId)}</span>
            </span>
            {prospect.operatorUserId ? (
              <span>
                {t('outreach.header.operator', 'Operator')}: <span className="text-foreground">{userLabel(prospect.operatorUserId)}</span>
              </span>
            ) : null}
            {overview.followUpDueAt ? (
              <span data-testid="outreach-follow-up-due">
                {t('outreach.header.followUpDue', 'Follow-up due')}: <span className="text-foreground">{formatDate(overview.followUpDueAt)}</span>
              </span>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {prospect.outreachState === 'on_hold' && viewer.canResume ? (
            <Button type="button" size="sm" onClick={() => void resume()} disabled={pendingKey !== null} data-testid="outreach-resume">
              <Play className="size-4" aria-hidden />
              {t('outreach.actions.resume', 'Resume')}
            </Button>
          ) : null}
          {canAct ? (
            <Button type="button" size="sm" variant="outline" onClick={openLogTouch} disabled={pendingKey !== null || overview.pendingConnectionTouchId !== null} data-testid="outreach-log-touch">
              <MessageSquarePlus className="size-4" aria-hidden />
              {t('outreach.actions.logTouch', 'Log touch')}
            </Button>
          ) : null}
        </div>
      </div>

      <div className="space-y-3">
        <h2 className="text-sm font-semibold">{t('outreach.drafts.title', 'Drafts')}</h2>
        {activeDrafts.map((draft) => (
          <DraftPanel
            key={draft.id}
            overview={overview}
            draft={draft}
            channel={draft.channel}
            blockedReason={blockedReason}
            pendingKey={pendingKey}
            run={run}
            onLogAsSent={openLogAsSent}
          />
        ))}
        <div className="space-y-2">
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1">
              <Label htmlFor="outreach-new-channel">{t('outreach.drafts.newChannel', 'New draft channel')}</Label>
              <Select value={selectedChannel} onValueChange={setNewChannel}>
                <SelectTrigger id="outreach-new-channel" className="w-60" data-testid="outreach-new-channel">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {channelChoices.map((channel) => (
                    <SelectItem key={channel} value={channel}>
                      {t(`outreach.channel.${channel}`, channel)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          {hasActiveForChannel ? (
            <p className="text-xs text-muted-foreground">
              {t('outreach.drafts.replaceHint', 'Creating a new draft on this channel supersedes the active one.')}
            </p>
          ) : null}
          <DraftPanel
            key={`new-${selectedChannel}`}
            overview={overview}
            draft={null}
            channel={selectedChannel}
            blockedReason={blockedReason}
            pendingKey={pendingKey}
            run={run}
            onLogAsSent={openLogAsSent}
          />
        </div>
      </div>

      <div className="space-y-3">
        <h2 className="text-sm font-semibold">{t('outreach.timeline.title', 'Touch timeline')}</h2>
        <TouchTimeline
          touches={overview.touches}
          userLabel={userLabel}
          canAct={canAct}
          pendingConnectionTouchId={overview.pendingConnectionTouchId}
          pendingKey={pendingKey}
          onOutcome={recordOutcome}
        />
      </div>

      {touchDialog ? (
        <TouchDialog
          open
          title={touchDialog.title}
          initial={touchDialog.initial}
          onClose={() => setTouchDialog(null)}
          onSubmit={submitTouch}
        />
      ) : null}
    </div>
  )
}

export default OutreachWorkspace
