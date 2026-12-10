"use client"

import * as React from 'react'
import { Languages, Pencil, RotateCcw, Sparkles } from 'lucide-react'
import { Button } from '@open-mercato/ui/primitives/button'
import { Input } from '@open-mercato/ui/primitives/input'
import { Label } from '@open-mercato/ui/primitives/label'
import { Textarea } from '@open-mercato/ui/primitives/textarea'
import { Spinner } from '@open-mercato/ui/primitives/spinner'
import { apiCall } from '@open-mercato/ui/backend/utils/apiCall'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import type { ClaimReplyEdit, ClaimReplyText, CustomerReplyProposal } from '../../../data/validators'

export type ReplySide = 'customer' | 'pl'

export type ReplyDraft = {
  customer: ClaimReplyText
  pl: ClaimReplyText
  staleSide: ReplySide | null
}

export function draftFromReply(reply: CustomerReplyProposal): ReplyDraft {
  return {
    customer: { subject: reply.subject, body: reply.body },
    pl: { subject: reply.translationPl.subject, body: reply.translationPl.body },
    staleSide: null,
  }
}

function sameText(left: ClaimReplyText, right: ClaimReplyText): boolean {
  return left.subject.trim() === right.subject.trim() && left.body.trim() === right.body.trim()
}

export function isDraftChanged(draft: ReplyDraft, reply: CustomerReplyProposal): boolean {
  const original = draftFromReply(reply)
  return !sameText(draft.customer, original.customer) || !sameText(draft.pl, original.pl)
}

export function isDraftValid(draft: ReplyDraft): boolean {
  return [draft.customer, draft.pl].every((side) => side.subject.trim().length > 0 && side.body.trim().length > 0)
}

export function draftToEdit(draft: ReplyDraft): ClaimReplyEdit {
  return {
    subject: draft.customer.subject.trim(),
    body: draft.customer.body.trim(),
    translationPl: { subject: draft.pl.subject.trim(), body: draft.pl.body.trim() },
  }
}

export function otherSide(side: ReplySide): ReplySide {
  return side === 'customer' ? 'pl' : 'customer'
}

type ReplyEditorProps = {
  claimId: string
  language: string
  draft: ReplyDraft
  onDraftChange: (draft: ReplyDraft) => void
  onReset: () => void
  changed: boolean
}

function EditableCard({
  side,
  heading,
  text,
  disabled,
  onChange,
  footer,
}: {
  side: ReplySide
  heading: string
  text: ClaimReplyText
  disabled: boolean
  onChange: (text: ClaimReplyText) => void
  footer?: React.ReactNode
}) {
  const t = useT()
  const subjectId = `selena-reply-${side}-subject`
  const bodyId = `selena-reply-${side}-body`
  return (
    <div className="flex h-full min-w-0 flex-col gap-2 rounded-lg border border-border bg-muted p-4" data-testid={`selena-claim-reply-edit-${side}`}>
      <span className="text-xs font-medium text-muted-foreground">{heading}</span>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={subjectId}>{t('selena_demo.claimInsight.reply.edit.subject', 'Subject')}</Label>
        <Input id={subjectId} value={text.subject} disabled={disabled} onChange={(event) => onChange({ ...text, subject: event.target.value })} />
      </div>
      <div className="flex flex-1 flex-col gap-1.5">
        <Label htmlFor={bodyId}>{t('selena_demo.claimInsight.reply.edit.body', 'Message')}</Label>
        <Textarea
          id={bodyId}
          rows={12}
          className="flex-1"
          value={text.body}
          disabled={disabled}
          onChange={(event) => onChange({ ...text, body: event.target.value })}
        />
      </div>
      {footer}
    </div>
  )
}

export function ReplyEditor({ claimId, language, draft, onDraftChange, onReset, changed }: ReplyEditorProps) {
  const t = useT()
  const [translating, setTranslating] = React.useState(false)
  const languageCode = language.toUpperCase()
  const languageLabel = t('selena_demo.claimInsight.reply.edit.customerVersion', 'the {language} version', { language: languageCode })
  const polishLabel = t('selena_demo.claimInsight.reply.edit.polishVersion', 'the Polish version')

  const updateSide = React.useCallback((side: ReplySide, text: ClaimReplyText) => {
    onDraftChange({ ...draft, [side]: text, staleSide: otherSide(side) })
  }, [draft, onDraftChange])

  const retranslate = React.useCallback(async () => {
    const target = draft.staleSide
    if (!target) return
    const source = draft[otherSide(target)]
    if (source.subject.trim().length === 0 || source.body.trim().length === 0) return
    setTranslating(true)
    try {
      const response = await apiCall<ClaimReplyText & { error?: string }>(`/api/selena_demo/claims/${claimId}/reply-translate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          direction: target === 'pl' ? 'to_pl' : 'to_customer',
          subject: source.subject.trim(),
          body: source.body.trim(),
        }),
      })
      const result = response.result
      if (!response.ok || !result || typeof result.subject !== 'string' || typeof result.body !== 'string') {
        const message = result && typeof result.error === 'string' ? result.error : null
        flash(message ?? t('selena_demo.errors.translationFailed', 'The agent could not translate the reply'), 'error')
        return
      }
      onDraftChange({ ...draft, [target]: { subject: result.subject, body: result.body }, staleSide: null })
      flash(t('selena_demo.claimInsight.reply.edit.translated', 'The agent translated {target}.', {
        target: target === 'pl' ? polishLabel : languageLabel,
      }), 'success')
    } finally {
      setTranslating(false)
    }
  }, [claimId, draft, languageLabel, onDraftChange, polishLabel, t])

  const hint = (side: ReplySide) => {
    if (draft.staleSide !== side) return null
    const editedLabel = side === 'pl' ? languageLabel : polishLabel
    const targetLabel = side === 'pl' ? polishLabel : languageLabel
    return (
      <div
        className="mt-auto flex flex-col gap-2 rounded-md border border-status-info-border bg-status-info-bg p-3 text-sm text-status-info-text"
        data-testid={`selena-claim-reply-translate-hint-${side}`}
      >
        <span className="inline-flex items-start gap-2">
          <Sparkles className="mt-0.5 size-4 shrink-0" aria-hidden />
          {t('selena_demo.claimInsight.reply.edit.hint', 'You changed {edited}. The agent can translate {target} again so both say the same.', {
            edited: editedLabel,
            target: targetLabel,
          })}
        </span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="self-start"
          disabled={translating}
          onClick={() => { void retranslate() }}
          data-testid={`selena-claim-reply-translate-${side}`}
        >
          {translating ? <Spinner size="sm" /> : <Languages className="size-4" aria-hidden />}
          {translating
            ? t('selena_demo.claimInsight.reply.edit.translating', 'The agent is translating…')
            : t('selena_demo.claimInsight.reply.edit.translate', 'Translate {target} again', { target: targetLabel })}
        </Button>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 md:grid-cols-2">
        <EditableCard
          side="customer"
          heading={`${t('selena_demo.claimInsight.reply.title', 'Customer reply')} (${languageCode})`}
          text={draft.customer}
          disabled={translating && draft.staleSide === 'customer'}
          onChange={(text) => updateSide('customer', text)}
          footer={hint('customer')}
        />
        <EditableCard
          side="pl"
          heading={t('selena_demo.claimInsight.email.translation', 'Polish translation')}
          text={draft.pl}
          disabled={translating && draft.staleSide === 'pl'}
          onChange={(text) => updateSide('pl', text)}
          footer={hint('pl')}
        />
      </div>
      {changed ? (
        <Button type="button" variant="ghost" size="sm" className="self-start" disabled={translating} onClick={onReset} data-testid="selena-claim-reply-reset">
          <RotateCcw className="size-4" aria-hidden />
          {t('selena_demo.claimInsight.reply.edit.reset', 'Restore the agent’s draft')}
        </Button>
      ) : null}
    </div>
  )
}

export function ReplyEditToggle({ editing, onToggle }: { editing: boolean; onToggle: () => void }) {
  const t = useT()
  return (
    <Button type="button" variant="outline" size="sm" onClick={onToggle} data-testid="selena-claim-reply-edit-toggle">
      <Pencil className="size-4" aria-hidden />
      {editing
        ? t('selena_demo.claimInsight.reply.edit.preview', 'Preview')
        : t('selena_demo.claimInsight.reply.edit.start', 'Edit the reply')}
    </Button>
  )
}
