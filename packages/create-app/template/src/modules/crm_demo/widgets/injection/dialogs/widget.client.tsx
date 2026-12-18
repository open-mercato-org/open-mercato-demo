"use client"

import * as React from 'react'
import { useRouter } from 'next/navigation'
import {
  ArrowUpRight,
  Check,
  CheckCheck,
  FileText,
  History,
  Inbox,
  Loader2,
  MailOpen,
  Pause,
  Reply,
  Send,
  Sparkles,
} from 'lucide-react'
import type { InjectionWidgetComponentProps } from '@open-mercato/shared/modules/widgets/injection'
import { useT, type TranslateFn } from '@open-mercato/shared/lib/i18n/context'
import { cn } from '@open-mercato/shared/lib/utils'
import { apiCall } from '@open-mercato/ui/backend/utils/apiCall'
import { useGuardedMutation } from '@open-mercato/ui/backend/injection/useGuardedMutation'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { LoadingMessage, ErrorMessage } from '@open-mercato/ui/backend/detail'
import { Button } from '@open-mercato/ui/primitives/button'
import { Input } from '@open-mercato/ui/primitives/input'
import { Textarea } from '@open-mercato/ui/primitives/textarea'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@open-mercato/ui/primitives/dialog'
import { ORDER_STEPS, PANEL_PRODUCTS, PROCESSING_STEPS, SALES_REP, stepIndex } from '../../../lib/constants'
import type { OrderDetail } from '../../../lib/types'
import { refreshDemoState, requestBoardRefresh, useDemoState } from '../../../components/demoStore'
import { formatMoney, initialsOf, isProcessingStep, relativeAge } from '../../../components/crmDemoFormat'

type DialogKind = 'request' | 'draft' | 'sent' | 'reply'

type DialogTarget = { kind: DialogKind; orderId: string; nonce: number }

type OrderResponse = { order?: OrderDetail; error?: string }

type DialogMutationContext = {
  formId: string
  resourceKind: string
  retryLastMutation: () => Promise<boolean>
}

const POLL_MS = 700
const DIALOG_KINDS: readonly DialogKind[] = ['request', 'draft', 'sent', 'reply']

function readOpenDetail(event: Event): { kind: DialogKind; orderId: string } | null {
  const detail = (event as CustomEvent<unknown>).detail
  if (!detail || typeof detail !== 'object') return null
  const candidate = detail as { kind?: unknown; orderId?: unknown }
  if (typeof candidate.orderId !== 'string' || !candidate.orderId) return null
  if (typeof candidate.kind !== 'string' || !DIALOG_KINDS.includes(candidate.kind as DialogKind)) return null
  return { kind: candidate.kind as DialogKind, orderId: candidate.orderId }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function highlightPatterns(order: OrderDetail): RegExp | null {
  const extracted = order.extracted
  if (!extracted) return null
  const parts: string[] = []
  if (extracted.areaM2 !== null) parts.push(`\\b${extracted.areaM2}\\s?(?:m²|m2|sq\\.? ?m|square met(?:re|er)s?)`)
  if (extracted.pitchDeg !== null) parts.push(`\\b${extracted.pitchDeg}\\s?(?:°|degrees?)`)
  if (extracted.ridgeM !== null) parts.push(`\\b${extracted.ridgeM}\\s?(?:met(?:re|er)s?|m)\\b`)
  if (extracted.city) parts.push(`\\b${escapeRegExp(extracted.city)}\\b`)
  if (extracted.panel !== null) parts.push(escapeRegExp(PANEL_PRODUCTS[extracted.panel] ?? ''))
  const usable = parts.filter((part) => part.length > 0)
  if (!usable.length) return null
  return new RegExp(`(${usable.join('|')})`, 'gi')
}

function HighlightedBody({ text, pattern }: { text: string; pattern: RegExp | null }) {
  if (!pattern) return <>{text}</>
  const pieces = text.split(pattern)
  return (
    <>
      {pieces.map((piece, index) =>
        index % 2 === 1 ? (
          <mark key={index} className="rounded-sm bg-muted px-0.5 font-medium text-foreground">
            {piece}
          </mark>
        ) : (
          <React.Fragment key={index}>{piece}</React.Fragment>
        ),
      )}
    </>
  )
}

function Sender({ name, email, time }: { name: string; email: string; time?: string | null }) {
  return (
    <div className="flex items-center gap-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold text-muted-foreground" aria-hidden="true">
        {initialsOf(name)}
      </span>
      <div className="min-w-0 flex-1">
        <strong className="block truncate text-sm font-semibold text-foreground">{name}</strong>
        <div className="truncate text-xs text-muted-foreground">{email}</div>
      </div>
      {time ? <span className="shrink-0 text-xs text-muted-foreground">{time}</span> : null}
    </div>
  )
}

function MailSection({
  eyebrow,
  subject,
  sender,
  body,
  pattern = null,
}: {
  eyebrow: string
  subject: string
  sender: React.ReactNode
  body: string
  pattern?: RegExp | null
}) {
  return (
    <section className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
      <div className="text-overline font-medium uppercase tracking-wide text-muted-foreground">{eyebrow}</div>
      <h3 className="text-base font-semibold leading-snug text-foreground">{subject}</h3>
      {sender}
      <div className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">
        <HighlightedBody text={body} pattern={pattern} />
      </div>
    </section>
  )
}

function AgentBadge({ order, t }: { order: OrderDetail; t: TranslateFn }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-xs font-medium text-muted-foreground">
      <Sparkles className="size-3" aria-hidden="true" />
      {order.agentMode === 'llm' ? t('crm_demo.dialogs.agent.llm', 'LLM') : t('crm_demo.dialogs.agent.scripted', 'Scripted agent')}
    </span>
  )
}

function AttachmentChip({ order, t }: { order: OrderDetail; t: TranslateFn }) {
  if (!order.quoteNumber) return null
  return (
    <a
      href={`/api/crm_demo/orders/${encodeURIComponent(order.id)}/pdf`}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex max-w-full items-center gap-3 rounded-lg border border-border bg-card px-3 py-2 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:shadow-focus"
      aria-label={t('crm_demo.dialogs.attachment.open', 'Open attached quote {file}', { file: `${order.quoteNumber}.pdf` })}
    >
      <span className="grid size-8 place-items-center rounded-md bg-muted text-muted-foreground" aria-hidden="true">
        <FileText className="size-4" />
      </span>
      <span className="flex min-w-0 flex-col">
        <b className="truncate text-sm font-semibold text-foreground">{order.quoteNumber}.pdf</b>
        {order.quoteTotal !== null ? (
          <small className="text-xs text-muted-foreground">
            {t('crm_demo.dialogs.attachment.net', '{amount} · Before VAT', { amount: formatMoney(order.quoteTotal) })}
          </small>
        ) : null}
      </span>
      <ArrowUpRight className="size-3.5 text-muted-foreground" aria-hidden="true" />
    </a>
  )
}

function ExtractedFields({ order, t }: { order: OrderDetail; t: TranslateFn }) {
  const extracted = order.extracted
  const missingLabel = t('crm_demo.dialogs.fields.missing', 'Missing')
  const rows: Array<{ key: string; label: string; value: string | null }> = [
    { key: 'areaM2', label: t('crm_demo.dialogs.fields.area', 'Roof area'), value: extracted?.areaM2 != null ? `${extracted.areaM2} m²` : null },
    { key: 'panel', label: t('crm_demo.dialogs.fields.panel', 'Panel'), value: extracted?.panel != null ? PANEL_PRODUCTS[extracted.panel] ?? null : null },
    { key: 'pitchDeg', label: t('crm_demo.dialogs.fields.pitch', 'Pitch'), value: extracted?.pitchDeg != null ? `${extracted.pitchDeg}°` : null },
    { key: 'ridgeM', label: t('crm_demo.dialogs.fields.ridge', 'Ridge caps'), value: extracted?.ridgeM != null ? `${extracted.ridgeM} m` : null },
    { key: 'city', label: t('crm_demo.dialogs.fields.city', 'Delivery city'), value: extracted?.city ?? null },
    { key: 'question', label: t('crm_demo.dialogs.fields.question', 'Customer question'), value: extracted?.question ?? null },
  ]
  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold text-foreground">{t('crm_demo.dialogs.fields.title', 'Extracted details')}</h3>
      {extracted ? (
        <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
          {rows.map((row) => (
            <div key={row.key} className="flex items-baseline justify-between gap-3 border-b border-border pb-2 text-sm">
              <dt className="text-muted-foreground">{row.label}</dt>
              <dd className={cn('text-right', row.value ? 'font-medium text-foreground' : 'text-muted-foreground')}>
                {row.value ?? (order.missing.includes(row.key) ? missingLabel : '—')}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-sm text-muted-foreground">{t('crm_demo.dialogs.fields.pending', 'The agent has not extracted the details yet.')}</p>
      )}
    </section>
  )
}

function formatClock(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

function ActivityTimeline({ order, paused, t }: { order: OrderDetail; paused: boolean; t: TranslateFn }) {
  const processing = isProcessingStep(order.step)
  const currentIndex = stepIndex(order.step)
  const upcoming = processing
    ? PROCESSING_STEPS.filter((step) => stepIndex(step) > currentIndex)
    : []
  const currentLabel = t(`crm_demo.steps.${order.step}`, order.stepLabel)
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <Sparkles className="size-4" aria-hidden="true" />
          {t('crm_demo.dialogs.activity.title', 'AI activity')}
        </h3>
        {processing ? (
          <span className="text-xs text-muted-foreground">
            {paused ? t('crm_demo.dialogs.activity.paused', 'Paused') : t('crm_demo.dialogs.activity.processing', 'Processing…')}
          </span>
        ) : null}
      </div>
      <ol className="flex flex-col gap-2.5" aria-live="polite">
        {order.activity.map((entry, index) => (
          <li key={`${entry.step}-${index}`} className="flex items-start gap-3 text-sm">
            <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-foreground text-background" aria-hidden="true">
              <Check className="size-3" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-3">
                <b className="font-medium text-foreground">{entry.label}</b>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{formatClock(entry.at)}</span>
              </div>
              {entry.detail ? <div className="mt-0.5 text-xs text-muted-foreground">{entry.detail}</div> : null}
            </div>
          </li>
        ))}
        {processing ? (
          <li className="flex items-start gap-3 text-sm">
            <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border border-foreground text-foreground" aria-hidden="true">
              {paused ? <Pause className="size-3" /> : <Loader2 className="size-3 motion-safe:animate-spin" />}
            </span>
            <div className="min-w-0 flex-1">
              <b className="font-medium text-foreground">{paused ? currentLabel : `${currentLabel}…`}</b>
              <div className="mt-1.5 h-0.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
                <div
                  className="h-full bg-foreground motion-safe:transition-all motion-safe:duration-300"
                  style={{ width: `${Math.round(Math.min(1, Math.max(0, order.progress)) * 100)}%` }}
                />
              </div>
            </div>
          </li>
        ) : null}
        {upcoming.map((step) => (
          <li key={step} className="flex items-start gap-3 text-sm text-muted-foreground">
            <span className="mt-0.5 size-5 shrink-0 rounded-full border border-border" aria-hidden="true" />
            <span>{t(`crm_demo.steps.${step}`, ORDER_STEPS.find((entry) => entry.key === step)?.label ?? step)}</span>
          </li>
        ))}
      </ol>
    </section>
  )
}

function RequestView({ order, paused, onOpenQuote, t }: { order: OrderDetail; paused: boolean; onOpenQuote: () => void; t: TranslateFn }) {
  const pattern = React.useMemo(() => highlightPatterns(order), [order])
  return (
    <div className="flex flex-col gap-5">
      <MailSection
        eyebrow={order.companyName}
        subject={order.subject}
        sender={<Sender name={order.contactName} email={order.contactEmail} time={relativeAge(t, order)} />}
        body={order.inboundBody}
        pattern={pattern}
      />
      {order.step === 'waiting' ? (
        <section className="flex flex-col gap-2 rounded-xl border border-foreground bg-muted p-4">
          <h3 className="text-sm font-semibold text-foreground">{t('crm_demo.dialogs.missing.title', 'Missing details')}</h3>
          <p className="text-sm text-muted-foreground">
            {t('crm_demo.dialogs.missing.description', 'The estimator cannot price this request yet. Proposed question to the customer:')}
          </p>
          {order.missingRequest ? (
            <blockquote className="whitespace-pre-wrap border-l-2 border-foreground pl-3 text-sm text-foreground">{order.missingRequest}</blockquote>
          ) : null}
        </section>
      ) : null}
      <ExtractedFields order={order} t={t} />
      {order.agentNote ? (
        <p className="rounded-lg border border-border bg-muted px-3 py-2 text-xs text-muted-foreground">{order.agentNote}</p>
      ) : null}
      <ActivityTimeline order={order} paused={paused} t={t} />
      {order.quoteNumber && order.quoteTotal !== null && order.step !== 'waiting' ? (
        <div className="flex items-center justify-between gap-3 border-t border-border pt-4 text-sm">
          <Button type="button" variant="link" className="h-auto gap-1 px-0 text-foreground" onClick={onOpenQuote}>
            <FileText className="size-4" aria-hidden="true" />
            {t('crm_demo.dialogs.request.openQuote', 'Open quote {number}', { number: order.quoteNumber })}
            <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </Button>
          <b className="font-semibold tabular-nums text-foreground">{formatMoney(order.quoteTotal)}</b>
        </div>
      ) : null}
    </div>
  )
}

function OriginalEmail({ order, t, collapsible = true }: { order: OrderDetail; t: TranslateFn; collapsible?: boolean }) {
  const [expanded, setExpanded] = React.useState(!collapsible)
  if (!expanded) {
    return (
      <Button
        type="button"
        variant="outline"
        className="h-auto w-full justify-start gap-3 rounded-xl px-4 py-3 text-left"
        onClick={() => setExpanded(true)}
      >
        <History className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="flex min-w-0 flex-col">
          <span className="text-xs text-muted-foreground">{t('crm_demo.dialogs.thread.original', 'Original email')} · {order.contactName}</span>
          <span className="truncate text-sm font-medium text-foreground">{order.subject}</span>
        </span>
      </Button>
    )
  }
  return (
    <MailSection
      eyebrow={t('crm_demo.dialogs.thread.originalRequest', 'Original request')}
      subject={order.subject}
      sender={<Sender name={order.contactName} email={order.contactEmail} time={relativeAge(t, order)} />}
      body={order.inboundBody}
    />
  )
}

function MailField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 border-b border-border py-2 text-sm">
      <span className="w-16 shrink-0 text-muted-foreground">{label}</span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}

function RecipientChip({ order }: { order: OrderDetail }) {
  return (
    <span className="inline-flex max-w-full items-center rounded-full bg-muted px-2.5 py-0.5 text-sm text-foreground">
      <span className="truncate">{order.contactName} &lt;{order.contactEmail}&gt;</span>
    </span>
  )
}

type DraftViewHandle = { submit: () => void }

type DraftViewProps = {
  order: OrderDetail
  t: TranslateFn
  busy: boolean
  onSave: (input: { subject: string; body: string }) => void
  onSend: (input: { subject: string; body: string }) => void
  onCancel: () => void
}

const DraftView = React.forwardRef<DraftViewHandle, DraftViewProps>(function DraftView({ order, t, busy, onSave, onSend, onCancel }, ref) {
  const [subject, setSubject] = React.useState(order.draftSubject ?? '')
  const [body, setBody] = React.useState(order.draftBody ?? '')
  const [errors, setErrors] = React.useState<{ subject?: string; body?: string }>({})

  const validate = React.useCallback((): { subject: string; body: string } | null => {
    const next: { subject?: string; body?: string } = {}
    if (!subject.trim()) next.subject = t('crm_demo.dialogs.draft.subjectRequired', 'Subject is required.')
    if (!body.trim()) next.body = t('crm_demo.dialogs.draft.bodyRequired', 'Message is required.')
    setErrors(next)
    if (next.subject || next.body) return null
    return { subject: subject.trim(), body: body.trim() }
  }, [body, subject, t])

  const send = React.useCallback(() => {
    if (busy) return
    const input = validate()
    if (input) onSend(input)
  }, [busy, onSend, validate])

  const save = React.useCallback(() => {
    if (busy) return
    const input = validate()
    if (input) onSave(input)
  }, [busy, onSave, validate])

  React.useImperativeHandle(ref, () => ({ submit: send }), [send])

  return (
    <>
      <div className="flex flex-col gap-4">
        <OriginalEmail order={order} t={t} />
        <section className="flex flex-col gap-1 rounded-xl border border-border bg-card p-4">
          <div className="mb-1 flex items-center justify-between gap-3">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Sparkles className="size-4" aria-hidden="true" />
              {t('crm_demo.dialogs.draft.aiDraft', 'AI draft')}
            </h3>
            <AgentBadge order={order} t={t} />
          </div>
          <MailField label={t('crm_demo.dialogs.mail.to', 'To')}>
            <RecipientChip order={order} />
          </MailField>
          <MailField label={t('crm_demo.dialogs.mail.subject', 'Subject')}>
            <Input
              value={subject}
              maxLength={300}
              onChange={(event) => setSubject(event.target.value)}
              aria-label={t('crm_demo.dialogs.mail.subject', 'Subject')}
              aria-invalid={errors.subject ? true : undefined}
            />
            {errors.subject ? <p className="mt-1 text-xs text-status-error-text">{errors.subject}</p> : null}
          </MailField>
          <div className="pt-3">
            <Textarea
              value={body}
              rows={12}
              maxLength={20000}
              onChange={(event) => setBody(event.target.value)}
              aria-label={t('crm_demo.dialogs.mail.body', 'Email message')}
              aria-invalid={errors.body ? true : undefined}
            />
            {errors.body ? <p className="mt-1 text-xs text-status-error-text">{errors.body}</p> : null}
          </div>
          <div className="pt-3">
            <AttachmentChip order={order} t={t} />
          </div>
        </section>
      </div>
      <DialogFooter
        leading={<span className="text-xs text-muted-foreground">{t('crm_demo.dialogs.draft.demoOnly', 'Demo only · No email will leave this app')}</span>}
      >
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t('crm_demo.dialogs.actions.cancel', 'Cancel')}
        </Button>
        <Button type="button" variant="outline" onClick={save} disabled={busy}>
          {t('crm_demo.dialogs.actions.saveDraft', 'Save draft')}
        </Button>
        <Button type="button" onClick={send} disabled={busy}>
          <Send className="size-4" aria-hidden="true" />
          {t('crm_demo.dialogs.actions.approveSend', 'Approve & send')}
        </Button>
      </DialogFooter>
    </>
  )
})

function SentReply({ order, t }: { order: OrderDetail; t: TranslateFn }) {
  const sentAt = order.sentAt ? new Date(order.sentAt).toLocaleString() : null
  return (
    <section className="flex flex-col gap-1 rounded-xl border border-border bg-card p-4">
      <div className="mb-1 flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <CheckCheck className="size-4" aria-hidden="true" />
          {t('crm_demo.dialogs.sent.reply', 'Sent reply')}
        </h3>
        {sentAt ? <span className="text-xs text-muted-foreground">{sentAt}</span> : null}
      </div>
      <MailField label={t('crm_demo.dialogs.mail.from', 'From')}>
        <span className="text-foreground">{SALES_REP.name}</span>
      </MailField>
      <MailField label={t('crm_demo.dialogs.mail.to', 'To')}>
        <RecipientChip order={order} />
      </MailField>
      <MailField label={t('crm_demo.dialogs.mail.subject', 'Subject')}>
        <span className="font-medium text-foreground">{order.sentSubject ?? order.draftSubject ?? ''}</span>
      </MailField>
      <div className="whitespace-pre-wrap pt-3 text-sm leading-relaxed text-foreground">{order.sentBody ?? order.draftBody ?? ''}</div>
      <div className="pt-3">
        <AttachmentChip order={order} t={t} />
      </div>
    </section>
  )
}

function SentView({ order, t }: { order: OrderDetail; t: TranslateFn }) {
  return (
    <div className="flex flex-col gap-4">
      <OriginalEmail order={order} t={t} />
      <SentReply order={order} t={t} />
    </div>
  )
}

function ReplyView({ order, t }: { order: OrderDetail; t: TranslateFn }) {
  const receivedAt = order.replyReceivedAt ? new Date(order.replyReceivedAt).toLocaleString() : null
  return (
    <div className="flex flex-col gap-4">
      <div className="flex w-full items-center gap-3 rounded-xl border border-border px-4 py-3">
        <Send className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="flex min-w-0 flex-col">
          <span className="text-xs text-muted-foreground">
            {t('crm_demo.dialogs.reply.sentQuote', 'Sent quote {number}', { number: order.quoteNumber ?? '' })} · {SALES_REP.name}
          </span>
          <span className="truncate text-sm font-medium text-foreground">{order.sentSubject ?? order.subject}</span>
        </span>
      </div>
      <section className="flex flex-col gap-3 rounded-xl border border-foreground bg-card p-4">
        <div className="text-overline font-medium uppercase tracking-wide text-muted-foreground">
          {t('crm_demo.dialogs.reply.eyebrow', 'Customer reply')}
        </div>
        <h3 className="text-base font-semibold leading-snug text-foreground">
          {t('crm_demo.dialogs.reply.subject', 'Re: {subject}', { subject: order.sentSubject ?? order.subject })}
        </h3>
        <Sender name={order.contactName} email={order.contactEmail} time={receivedAt} />
        <div className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">{order.replyBody ?? ''}</div>
        {order.replyReviewedAt ? (
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
            <Check className="size-3" aria-hidden="true" />
            {t('crm_demo.dialogs.reply.reviewed', 'Reviewed')}
          </span>
        ) : null}
      </section>
    </div>
  )
}

function resolveView(kind: DialogKind, order: OrderDetail): DialogKind {
  if (kind === 'draft' && order.step === 'sent') return 'sent'
  if (kind === 'sent' && order.step === 'draft') return 'draft'
  if (kind === 'reply' && !order.replyBody) return order.step === 'sent' ? 'sent' : 'request'
  if ((kind === 'draft' || kind === 'sent') && order.step !== 'draft' && order.step !== 'sent') return 'request'
  return kind
}

function OrderDialog({ target, onKindChange, onClose }: { target: DialogTarget; onKindChange: (kind: DialogKind) => void; onClose: () => void }) {
  const t = useT()
  const router = useRouter()
  const paused = useDemoState()?.paused ?? false
  const [order, setOrder] = React.useState<OrderDetail | null>(null)
  const [loadError, setLoadError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)
  const draftRef = React.useRef<DraftViewHandle | null>(null)
  const mountedRef = React.useRef(true)

  const { runMutation, retryLastMutation } = useGuardedMutation<DialogMutationContext>({ contextId: 'crm-demo-dialogs' })
  const mutationContext = React.useMemo<DialogMutationContext>(
    () => ({ formId: 'crm-demo-dialogs', resourceKind: 'crm_demo.order', retryLastMutation }),
    [retryLastMutation],
  )

  React.useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const load = React.useCallback(async () => {
    const call = await apiCall<OrderResponse>(`/api/crm_demo/orders/${encodeURIComponent(target.orderId)}`)
    if (!mountedRef.current) return
    if (!call.ok || !call.result?.order) {
      setLoadError(call.result?.error ?? t('crm_demo.dialogs.errors.load', 'Could not load the order.'))
      return
    }
    setLoadError(null)
    setOrder(call.result.order)
  }, [t, target.orderId])

  React.useEffect(() => {
    void load()
  }, [load])

  const view = order ? resolveView(target.kind, order) : target.kind
  const processing = order ? isProcessingStep(order.step) : false
  const shouldPoll = view === 'request' && processing

  React.useEffect(() => {
    if (!shouldPoll) return
    const timer = window.setInterval(() => {
      void load()
    }, POLL_MS)
    return () => window.clearInterval(timer)
  }, [load, shouldPoll])

  const mutate = React.useCallback(
    async (path: string, method: 'POST' | 'PUT', body?: Record<string, unknown>): Promise<OrderDetail | null> => {
      setBusy(true)
      try {
        return await runMutation({
          operation: async () => {
            const call = await apiCall<OrderResponse>(path, {
              method,
              headers: { 'content-type': 'application/json' },
              body: body ? JSON.stringify(body) : undefined,
            })
            if (!call.ok) {
              const message = call.result?.error
              throw new Error(typeof message === 'string' && message ? message : '[internal] crm_demo dialog mutation failed')
            }
            return call.result?.order ?? null
          },
          context: mutationContext,
          mutationPayload: body,
        })
      } finally {
        if (mountedRef.current) setBusy(false)
      }
    },
    [mutationContext, runMutation],
  )

  const reportFailure = React.useCallback(
    (err: unknown, fallbackKey: string, fallback: string) => {
      const message = err instanceof Error && err.message && !err.message.startsWith('[internal]') ? err.message : t(fallbackKey, fallback)
      flash(message, 'error')
    },
    [t],
  )

  const afterChange = React.useCallback(() => {
    void refreshDemoState()
    requestBoardRefresh()
  }, [])

  const handleSave = React.useCallback(
    async (input: { subject: string; body: string }) => {
      if (!order) return
      try {
        const updated = await mutate(`/api/crm_demo/orders/${encodeURIComponent(order.id)}/draft`, 'PUT', input)
        if (updated && mountedRef.current) setOrder(updated)
        flash(t('crm_demo.dialogs.flash.draftSaved', 'Draft saved'), 'success')
        void refreshDemoState()
      } catch (err) {
        reportFailure(err, 'crm_demo.dialogs.errors.save', 'Could not save the draft.')
      }
    },
    [mutate, order, reportFailure, t],
  )

  const handleSend = React.useCallback(
    async (input: { subject: string; body: string }) => {
      if (!order) return
      try {
        await mutate(`/api/crm_demo/orders/${encodeURIComponent(order.id)}/send`, 'POST', input)
        flash(t('crm_demo.dialogs.flash.sent', 'Quote sent'), 'success')
        onClose()
        afterChange()
      } catch (err) {
        reportFailure(err, 'crm_demo.dialogs.errors.send', 'Could not send the e-mail.')
      }
    },
    [afterChange, mutate, onClose, order, reportFailure, t],
  )

  const handleMarkReviewed = React.useCallback(async () => {
    if (!order) return
    try {
      await mutate(`/api/crm_demo/orders/${encodeURIComponent(order.id)}/mark-reviewed`, 'POST')
      flash(t('crm_demo.dialogs.flash.reviewed', 'Reply marked as reviewed'), 'success')
      onClose()
      afterChange()
    } catch (err) {
      reportFailure(err, 'crm_demo.dialogs.errors.review', 'Could not update the reply.')
    }
  }, [afterChange, mutate, onClose, order, reportFailure, t])

  const openQuote = React.useCallback(() => {
    if (!order) return
    onClose()
    router.push(`/backend/crm-demo/quotes?order=${encodeURIComponent(order.id)}`)
  }, [onClose, order, router])

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return
    if (view === 'draft' && draftRef.current) {
      event.preventDefault()
      draftRef.current.submit()
      return
    }
    if (view === 'reply' && order && !order.replyReviewedAt && !busy) {
      event.preventDefault()
      void handleMarkReviewed()
    }
  }

  const titles: Record<DialogKind, { label: string; icon: React.ReactNode }> = {
    request: {
      label: order?.kind === 'generated'
        ? t('crm_demo.dialogs.request.titleNumbered', 'Customer request #{number}', { number: order.orderNumber })
        : t('crm_demo.dialogs.request.title', 'Customer request'),
      icon: <Inbox className="size-5" aria-hidden="true" />,
    },
    draft: { label: t('crm_demo.dialogs.draft.title', 'Review email draft'), icon: <MailOpen className="size-5" aria-hidden="true" /> },
    sent: { label: t('crm_demo.dialogs.sent.title', 'Sent email'), icon: <Send className="size-5" aria-hidden="true" /> },
    reply: { label: t('crm_demo.dialogs.reply.title', 'Customer reply'), icon: <Reply className="size-5" aria-hidden="true" /> },
  }
  const title = titles[view]

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent size="lg" onKeyDown={handleKeyDown} aria-describedby={undefined}>
        <DialogHeader leading={title.icon}>
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle>{title.label}</DialogTitle>
            {order && view === 'request' ? <AgentBadge order={order} t={t} /> : null}
          </div>
          {order ? <span className="text-sm text-muted-foreground">{order.companyName} · {order.contactName}</span> : null}
        </DialogHeader>

        {!order && !loadError ? <LoadingMessage label={t('crm_demo.dialogs.loading', 'Loading…')} /> : null}
        {!order && loadError ? <ErrorMessage label={loadError} /> : null}

        {order && view === 'request' ? (
          <>
            <RequestView order={order} paused={paused} onOpenQuote={openQuote} t={t} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                {t('crm_demo.dialogs.actions.close', 'Close')}
              </Button>
              {order.step === 'draft' ? (
                <Button type="button" onClick={() => onKindChange('draft')}>
                  <MailOpen className="size-4" aria-hidden="true" />
                  {t('crm_demo.dialogs.actions.reviewDraft', 'Review draft')}
                </Button>
              ) : order.step === 'sent' ? (
                <Button type="button" onClick={() => onKindChange(order.hasUnreadReply ? 'reply' : 'sent')}>
                  <CheckCheck className="size-4" aria-hidden="true" />
                  {order.hasUnreadReply
                    ? t('crm_demo.dialogs.actions.readReply', 'Read reply')
                    : t('crm_demo.dialogs.actions.viewSent', 'View sent email')}
                </Button>
              ) : null}
            </DialogFooter>
          </>
        ) : null}

        {order && view === 'draft' ? (
          <DraftView
            key={order.id}
            ref={draftRef}
            order={order}
            t={t}
            busy={busy}
            onSave={(input) => void handleSave(input)}
            onSend={(input) => void handleSend(input)}
            onCancel={onClose}
          />
        ) : null}

        {order && view === 'sent' ? (
          <>
            <SentView order={order} t={t} />
            <DialogFooter
              leading={<span className="text-xs text-muted-foreground">{t('crm_demo.dialogs.sent.demoOnly', 'Sent in demo only')}</span>}
            >
              {order.replyBody ? (
                <Button type="button" variant="outline" onClick={() => onKindChange('reply')}>
                  <Reply className="size-4" aria-hidden="true" />
                  {t('crm_demo.dialogs.actions.readReply', 'Read reply')}
                </Button>
              ) : null}
              <Button type="button" onClick={onClose}>
                {t('crm_demo.dialogs.actions.done', 'Done')}
              </Button>
            </DialogFooter>
          </>
        ) : null}

        {order && view === 'reply' ? (
          <>
            <ReplyView order={order} t={t} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onKindChange('sent')}>
                <Send className="size-4" aria-hidden="true" />
                {t('crm_demo.dialogs.actions.openSent', 'Open sent email')}
              </Button>
              {order.replyReviewedAt ? (
                <Button type="button" onClick={onClose}>
                  {t('crm_demo.dialogs.actions.done', 'Done')}
                </Button>
              ) : (
                <Button type="button" onClick={() => void handleMarkReviewed()} disabled={busy}>
                  <Check className="size-4" aria-hidden="true" />
                  {t('crm_demo.dialogs.actions.markReviewed', 'Mark reviewed')}
                </Button>
              )}
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

export default function CrmDemoDialogsWidget(_props: InjectionWidgetComponentProps<Record<string, unknown>, Record<string, unknown>>) {
  const [target, setTarget] = React.useState<DialogTarget | null>(null)

  React.useEffect(() => {
    const handleOpen = (event: Event) => {
      const detail = readOpenDetail(event)
      if (!detail) return
      setTarget((previous) => ({ ...detail, nonce: (previous?.nonce ?? 0) + 1 }))
    }
    window.addEventListener('crm-demo:open', handleOpen)
    return () => window.removeEventListener('crm-demo:open', handleOpen)
  }, [])

  const handleClose = React.useCallback(() => setTarget(null), [])
  const handleKindChange = React.useCallback((kind: DialogKind) => {
    setTarget((previous) => (previous ? { ...previous, kind } : previous))
  }, [])

  if (!target) return null
  return (
    <OrderDialog
      key={`${target.orderId}:${target.nonce}`}
      target={target}
      onKindChange={handleKindChange}
      onClose={handleClose}
    />
  )
}
