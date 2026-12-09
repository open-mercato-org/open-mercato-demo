"use client"

import * as React from 'react'
import { Check, Copy, ExternalLink, Lock, Pencil, Send, Sparkles, ThumbsUp, Trash2, X } from 'lucide-react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { Button } from '@open-mercato/ui/primitives/button'
import { Checkbox } from '@open-mercato/ui/primitives/checkbox'
import { Input } from '@open-mercato/ui/primitives/input'
import { Label } from '@open-mercato/ui/primitives/label'
import { Textarea } from '@open-mercato/ui/primitives/textarea'
import { Tag } from '@open-mercato/ui/primitives/tag'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { countCharacters } from '../lib/channels'
import { describeMatchLeaf, factKeyName } from '../lib/matchReason'
import { DraftStatusBadge } from './badges'
import type { DraftDto, FactDto, LeafTraceDto, OutreachOverview } from './types'

export type MutationOutcome = { ok: true; result?: unknown } | { ok: false; message: string; code?: string; field?: string }

export type MutationRunner = (request: {
  key: string
  method: 'POST' | 'PUT'
  url: string
  body: Record<string, unknown>
  updatedAt?: string | null
  successMessage: string
}) => Promise<MutationOutcome>

type DraftPanelProps = {
  overview: OutreachOverview
  draft: DraftDto | null
  channel: string
  blockedReason: string | null
  pendingKey: string | null
  run: MutationRunner
  onLogAsSent: (draft: DraftDto) => void
  ownerLabel?: string
}

function TraceList({ title, leaves, invert }: { title: string; leaves: LeafTraceDto[]; invert?: boolean }) {
  const t = useT()
  if (leaves.length === 0) return null
  return (
    <div className="space-y-1.5">
      <div className="text-xs font-medium text-muted-foreground">{title}</div>
      <ul className="space-y-1.5" data-testid="outreach-match-trace">
        {leaves.map((leaf, index) => {
          const good = invert ? !leaf.passed : leaf.passed
          const phrase = describeMatchLeaf(t, leaf)
          return (
            <li key={`${leaf.field}-${index}`} className="flex items-start gap-2 text-sm" title={`${leaf.field} ${leaf.operator}`}>
              {good ? (
                <Check className="mt-0.5 size-4 shrink-0 text-status-success-icon" aria-label={t('outreach.match.met', 'Met')} />
              ) : (
                <X className="mt-0.5 size-4 shrink-0 text-status-error-icon" aria-label={t('outreach.match.notMet', 'Not met')} />
              )}
              <span className="min-w-0">
                <span className={good ? undefined : 'text-muted-foreground'}>{phrase.text}</span>
                {phrase.detail ? <span className="ml-1.5 text-xs text-muted-foreground">{phrase.detail}</span> : null}
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function FactRow({ fact, selectable, checked, onToggle }: { fact: FactDto; selectable: boolean; checked: boolean; onToggle: (next: boolean) => void }) {
  const t = useT()
  return (
    <li className="flex items-start gap-2 text-sm">
      {selectable ? (
        <Checkbox
          checked={checked}
          onCheckedChange={(next) => onToggle(next === true)}
          aria-label={t('outreach.draft.useFact', 'Use this fact')}
        />
      ) : null}
      <div className="min-w-0 space-y-0.5">
        <div className="text-xs font-medium text-muted-foreground" title={fact.key}>{factKeyName(t, fact.key)}</div>
        <div className="break-words">{fact.value}</div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <a href={fact.sourceUrl} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-primary hover:underline">
            <ExternalLink className="size-3" aria-hidden />
            {t('outreach.draft.source', 'Source')}
          </a>
          <span>{String(fact.observedAt).slice(0, 10)}</span>
          {fact.status !== 'confirmed' ? <span className="text-status-warning-text">{t(`outreach.factStatus.${fact.status}`, fact.status)}</span> : null}
        </div>
      </div>
    </li>
  )
}

export function DraftPanel({ overview, draft, channel, blockedReason, pendingKey, run, onLogAsSent, ownerLabel }: DraftPanelProps) {
  const t = useT()
  const limits = overview.channelLimits[channel] ?? { body: 1000, subject: null }
  const isCreate = draft === null
  const [editing, setEditing] = React.useState(isCreate)
  const [subject, setSubject] = React.useState(draft?.subject ?? '')
  const [body, setBody] = React.useState(draft?.body ?? '')
  const [factIds, setFactIds] = React.useState<string[]>(draft?.factsUsed ?? overview.facts.filter((fact) => fact.status === 'confirmed').map((fact) => fact.id))
  const [error, setError] = React.useState<{ message: string; field?: string } | null>(null)

  const draftKey = draft ? `${draft.id}:${draft.updatedAt}` : `new:${channel}`
  const lastDraftKey = React.useRef(draftKey)
  React.useEffect(() => {
    if (lastDraftKey.current === draftKey) return
    lastDraftKey.current = draftKey
    setEditing(draft === null)
    setSubject(draft?.subject ?? '')
    setBody(draft?.body ?? '')
    setFactIds(draft?.factsUsed ?? overview.facts.filter((fact) => fact.status === 'confirmed').map((fact) => fact.id))
    setError(null)
  }, [draftKey, draft, overview.facts])

  const hook = draft ? overview.hooks[draft.hookId] ?? null : null
  const bodyCount = countCharacters(body)
  const subjectCount = countCharacters(subject)
  const overBody = bodyCount > limits.body
  const overSubject = limits.subject !== null && subjectCount > limits.subject
  const viewerMayAct = overview.viewer.isOwner || overview.viewer.isOperator
  const blocked = blockedReason !== null
  const busy = pendingKey !== null
  const factsById = new Map(overview.facts.map((fact) => [fact.id, fact]))
  const visibleFacts = editing ? overview.facts : (draft?.factsUsed ?? []).map((id) => factsById.get(id)).filter((fact): fact is FactDto => !!fact)

  const handleOutcome = (outcome: MutationOutcome) => {
    if (outcome.ok) {
      setError(null)
      return true
    }
    setError({ message: outcome.message, field: outcome.field })
    return false
  }

  const save = async () => {
    if (overBody || overSubject) return
    const payload: Record<string, unknown> = {
      body,
      subject: limits.subject === null ? null : subject,
      factsUsed: factIds,
    }
    if (isCreate) {
      const outcome = await run({
        key: 'create',
        method: 'POST',
        url: '/api/outreach/drafts',
        body: { ...payload, prospectId: overview.prospect.id, channel },
        successMessage: t('outreach.flash.draftCreated', 'Draft created'),
      })
      if (handleOutcome(outcome)) {
        setBody('')
        setSubject('')
      }
      return
    }
    const outcome = await run({
      key: `edit:${draft.id}`,
      method: 'PUT',
      url: '/api/outreach/drafts',
      body: { ...payload, id: draft.id },
      updatedAt: draft.updatedAt,
      successMessage: t('outreach.flash.draftSaved', 'Draft saved'),
    })
    if (handleOutcome(outcome)) setEditing(false)
  }

  const approve = async () => {
    if (!draft) return
    handleOutcome(await run({
      key: `approve:${draft.id}`,
      method: 'POST',
      url: `/api/outreach/drafts/${encodeURIComponent(draft.id)}/approve`,
      body: {},
      updatedAt: draft.updatedAt,
      successMessage: t('outreach.flash.draftApproved', 'Draft approved. Copy it and send it yourself.'),
    }))
  }

  const discard = async () => {
    if (!draft) return
    handleOutcome(await run({
      key: `discard:${draft.id}`,
      method: 'POST',
      url: `/api/outreach/drafts/${encodeURIComponent(draft.id)}/discard`,
      body: {},
      updatedAt: draft.updatedAt,
      successMessage: t('outreach.flash.draftDiscarded', 'Draft discarded'),
    }))
  }

  const copy = async () => {
    if (!draft) return
    const text = [draft.subject, draft.body].filter((part): part is string => !!part).join('\n\n')
    try {
      await navigator.clipboard.writeText(text)
      flash(t('outreach.flash.copied', 'Text copied'), 'success')
    } catch {
      flash(t('outreach.errors.copyFailed', 'Could not copy the text'), 'error')
    }
  }

  const hasMatchReason = !!draft?.hookMatchReason
  const hasFigures = !!draft && draft.figuresUsed.length > 0

  return (
    <section className="overflow-hidden rounded-lg border border-border bg-card" data-testid="outreach-draft-panel" data-channel={channel}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/30 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold">{t(`outreach.channel.${channel}`, channel)}</h3>
          {draft ? <DraftStatusBadge status={draft.status} /> : null}
          {draft?.origin === 'agent' ? <Tag>{t('outreach.draft.originAgent', 'Agent draft')}</Tag> : null}
          {draft?.edited ? <Tag>{t('outreach.draft.edited', 'Edited')}</Tag> : null}
        </div>
        {hook ? (
          <div className="inline-flex items-center gap-1.5 text-xs text-muted-foreground" data-testid="outreach-draft-hook">
            <Sparkles className="size-3.5" aria-hidden />
            {t('outreach.draft.hook', 'Hook')}: <span className="font-medium text-foreground">{hook.title}</span>
          </div>
        ) : draft?.hookTitle ? (
          <div className="text-xs text-muted-foreground">{draft.hookTitle}</div>
        ) : null}
      </div>

      <div className="space-y-4 p-4">
        {blockedReason ? (
          <p className="rounded-md border border-status-warning-border bg-status-warning-bg px-3 py-2 text-sm text-status-warning-text" data-testid="outreach-blocked">
            {blockedReason}
          </p>
        ) : null}

        {limits.subject !== null ? (
          <div className="space-y-1">
            <Label htmlFor={`outreach-subject-${channel}`}>{t('outreach.draft.subject', 'Subject')}</Label>
            <Input
              id={`outreach-subject-${channel}`}
              value={subject}
              disabled={!editing}
              aria-invalid={overSubject || error?.field === 'subject'}
              onChange={(event) => setSubject(event.target.value)}
            />
            <p className={overSubject ? 'text-right text-xs text-status-error-text' : 'text-right text-xs text-muted-foreground'}>
              {subjectCount} / {limits.subject}
            </p>
          </div>
        ) : null}

        <div className="space-y-1">
          <Label htmlFor={`outreach-body-${channel}`}>{t('outreach.draft.body', 'Message')}</Label>
          {editing ? (
            <Textarea
              id={`outreach-body-${channel}`}
              value={body}
              autoResize
              aria-invalid={overBody || error?.field === 'body'}
              onChange={(event) => setBody(event.target.value)}
              data-testid="outreach-draft-body"
            />
          ) : (
            <p className="whitespace-pre-wrap rounded-md border border-border bg-muted/30 px-3 py-2.5 text-sm leading-relaxed" data-testid="outreach-draft-body-text">
              {draft?.body}
            </p>
          )}
          <p className={overBody ? 'text-right text-xs text-status-error-text' : 'text-right text-xs text-muted-foreground'} data-testid="outreach-draft-counter">
            {bodyCount} / {limits.body}
          </p>
        </div>

        {error ? (
          <p role="alert" className="text-sm text-status-error-text" data-testid="outreach-draft-error">
            {error.message}
          </p>
        ) : null}

        <div className={hasMatchReason ? 'grid gap-4 md:grid-cols-2' : 'grid gap-4'}>
          {draft?.hookMatchReason ? (
            <div className="space-y-3 rounded-md bg-muted/40 p-3">
              <div className="text-xs font-semibold">{t('outreach.draft.matchReason', 'Match reason')}</div>
              <TraceList title={t('outreach.draft.useWhen', 'Use when')} leaves={draft.hookMatchReason.useWhen} />
              <TraceList title={t('outreach.draft.dontUseWhen', "Don't use when")} leaves={draft.hookMatchReason.dontUseWhen} invert />
            </div>
          ) : null}
          <div className="space-y-3">
            <div className="space-y-2">
              <div className="text-xs font-semibold">{t('outreach.draft.facts', 'Facts used')}</div>
              {visibleFacts.length === 0 ? (
                <p className="text-xs text-muted-foreground">{t('outreach.draft.noFacts', 'No confirmed facts yet.')}</p>
              ) : (
                <ul className="space-y-2.5" data-testid="outreach-draft-facts">
                  {visibleFacts.map((fact) => (
                    <FactRow
                      key={fact.id}
                      fact={fact}
                      selectable={editing}
                      checked={factIds.includes(fact.id)}
                      onToggle={(next) => setFactIds((current) => (next ? Array.from(new Set([...current, fact.id])) : current.filter((id) => id !== fact.id)))}
                    />
                  ))}
                </ul>
              )}
            </div>
            {hasFigures && draft ? (
              <div className="space-y-2">
                <div className="text-xs font-semibold">{t('outreach.draft.figures', 'Figures used')}</div>
                <div className="flex flex-wrap gap-2">
                  {draft.figuresUsed.map((figure) => (
                    <Tag key={figure.key}>
                      {figure.label ?? figure.key}: {figure.value}
                      {figure.unit ? (figure.unit === '%' ? '%' : ` ${figure.unit}`) : ''}
                    </Tag>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-3">
        {editing ? (
          <>
            <Button type="button" size="sm" onClick={() => void save()} disabled={busy || blocked || overBody || overSubject} data-testid="outreach-draft-save">
              {isCreate ? t('outreach.actions.createDraft', 'Create draft') : t('outreach.actions.save', 'Save')}
            </Button>
            {!isCreate ? (
              <Button type="button" size="sm" variant="outline" onClick={() => { setEditing(false); setBody(draft.body); setSubject(draft.subject ?? ''); setError(null) }}>
                {t('outreach.actions.cancel', 'Cancel')}
              </Button>
            ) : null}
          </>
        ) : null}
        {draft && !editing && draft.status === 'pending_approval' ? (
          <>
            {viewerMayAct ? (
              <Button type="button" size="sm" onClick={() => void approve()} disabled={busy || blocked} data-testid="outreach-draft-approve">
                <ThumbsUp className="size-4" aria-hidden />
                {t('outreach.actions.approve', 'Approve')}
              </Button>
            ) : null}
            <Button type="button" size="sm" variant="outline" onClick={() => setEditing(true)} disabled={busy || blocked} data-testid="outreach-draft-edit">
              <Pencil className="size-4" aria-hidden />
              {t('outreach.actions.edit', 'Edit')}
            </Button>
          </>
        ) : null}
        {draft && draft.status === 'approved' ? (
          <>
            {viewerMayAct ? (
              <Button type="button" size="sm" onClick={() => onLogAsSent(draft)} disabled={busy || blocked} data-testid="outreach-draft-log">
                <Send className="size-4" aria-hidden />
                {t('outreach.actions.logAsSent', 'Log as sent')}
              </Button>
            ) : null}
            <Button type="button" size="sm" variant="outline" onClick={() => void copy()} data-testid="outreach-draft-copy">
              <Copy className="size-4" aria-hidden />
              {t('outreach.actions.copy', 'Copy text')}
            </Button>
          </>
        ) : null}
        {draft && (draft.status === 'pending_approval' || draft.status === 'approved') && !editing ? (
          <Button type="button" size="sm" variant="ghost" className="ml-auto" onClick={() => void discard()} disabled={busy} data-testid="outreach-draft-discard">
            <Trash2 className="size-4" aria-hidden />
            {t('outreach.actions.discard', 'Discard')}
          </Button>
        ) : null}
        {draft && !editing && draft.status === 'pending_approval' && !viewerMayAct ? (
          <p
            className="flex w-full items-start gap-1.5 rounded-md border border-status-warning-border bg-status-warning-bg px-2.5 py-1.5 text-xs text-status-warning-text"
            data-testid="outreach-draft-approve-locked"
          >
            <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            {t('outreach.approve.ownerOnly', 'Only {owner} (owner) or their operator can approve. Take over the champion above to approve it yourself.', {
              owner: ownerLabel ?? t('outreach.approve.theOwner', 'the owner'),
            })}
          </p>
        ) : null}
      </div>
    </section>
  )
}

export default DraftPanel
