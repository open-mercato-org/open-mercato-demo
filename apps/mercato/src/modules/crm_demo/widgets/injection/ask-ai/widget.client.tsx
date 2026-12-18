"use client"

import * as React from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  PanelRightClose,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Star,
  Workflow,
} from 'lucide-react'
import { useT, type TranslateFn } from '@open-mercato/shared/lib/i18n/context'
import { cn } from '@open-mercato/shared/lib/utils'
import { readApiResultOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { useGuardedMutation } from '@open-mercato/ui/backend/injection/useGuardedMutation'
import { Button } from '@open-mercato/ui/primitives/button'
import { IconButton } from '@open-mercato/ui/primitives/icon-button'
import { formatMoney } from '../../../components/crmDemoFormat'
import { CRM_DEMO_ASK_AI_STATE_EVENT, CRM_DEMO_SESSION_KEYS } from '../../../lib/theme'
import {
  PRICING_ENGINE_PATH,
  PRIORITY_VIEW_PATH,
  WORKFLOW_DRAFTS_PATH,
  type AssistantApplyInput,
  type AssistantApplyResult,
  type AssistantReply,
  type PricingProposal,
  type PrioritySummary,
} from '../../../lib/assistant'

type SuggestionIntent = 'add_workflow' | 'priorities' | 'edit_pricing'

type ChatEntry =
  | { id: string; type: 'user'; text: string }
  | { id: string; type: 'reply'; reply: AssistantReply; resolved: boolean }
  | { id: string; type: 'workflowCreated'; created: boolean }
  | { id: string; type: 'priorities'; created: boolean; applied: boolean; summary: PrioritySummary; source: 'scripted' | 'llm' }
  | { id: string; type: 'pricingSaved'; value: number; pitch: number }
  | { id: string; type: 'cancelled' }
  | { id: string; type: 'error'; message: string }

type MutationContext = { formId: string; resourceKind: string; retryLastMutation: () => Promise<boolean> }

const SUGGESTIONS: Array<{ intent: SuggestionIntent; icon: React.ComponentType<{ className?: string }>; titleKey: string; title: string; detailKey: string; detail: string }> = [
  { intent: 'add_workflow', icon: Workflow, titleKey: 'crm_demo.askAi.suggestions.workflow.title', title: 'Add a workflow', detailKey: 'crm_demo.askAi.suggestions.workflow.detail', detail: 'Follow up after 3 business days' },
  { intent: 'priorities', icon: Star, titleKey: 'crm_demo.askAi.suggestions.priorities.title', title: 'Which leads need attention?', detailKey: 'crm_demo.askAi.suggestions.priorities.detail', detail: 'Create a Top priority view' },
  { intent: 'edit_pricing', icon: SlidersHorizontal, titleKey: 'crm_demo.askAi.suggestions.pricing.title', title: 'Edit pricing engine', detailKey: 'crm_demo.askAi.suggestions.pricing.detail', detail: 'Adjust the cutting allowance' },
]

const PANEL_CSS = [
  '[data-crm-demo-ask-ai]{top:var(--topbar-height,61px);bottom:0}',
  'body[data-crm-demo-deck="on"] [data-crm-demo-ask-ai]{bottom:4rem}',
  '@media (min-width:1280px){',
  'body[data-crm-demo-ask-ai="open"] #main-content{padding-right:25.5rem}',
  'body[data-crm-demo-ask-ai="open"] [data-crm-demo-deck]{right:24rem}',
  '}',
].join('\n')

let conversation: ChatEntry[] | null = null
let panelOpen: boolean | null = null
const listeners = new Set<() => void>()

function readSession<T>(key: string, fallback: T): T {
  try {
    const raw = window.sessionStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

function writeSession(key: string, value: unknown) {
  try {
    window.sessionStorage.setItem(key, JSON.stringify(value))
  } catch {
    // ignore storage failures
  }
}

function getConversation(): ChatEntry[] {
  if (conversation === null) {
    const stored = typeof window === 'undefined' ? [] : readSession<ChatEntry[]>(CRM_DEMO_SESSION_KEYS.askAiConversation, [])
    conversation = Array.isArray(stored) ? stored : []
  }
  return conversation
}

function setConversation(next: ChatEntry[]) {
  conversation = next
  writeSession(CRM_DEMO_SESSION_KEYS.askAiConversation, next)
  for (const listener of listeners) listener()
}

function subscribeConversation(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const EMPTY: ChatEntry[] = []

function useConversation(): ChatEntry[] {
  return React.useSyncExternalStore(subscribeConversation, getConversation, () => EMPTY)
}

function appendEntries(...entries: ChatEntry[]) {
  setConversation([...getConversation(), ...entries])
}

function resolveProposals() {
  const current = getConversation()
  if (!current.some((entry) => entry.type === 'reply' && !entry.resolved)) return
  setConversation(current.map((entry) => (entry.type === 'reply' && !entry.resolved ? { ...entry, resolved: true } : entry)))
}

function entryId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

function isBlockingDialogOpen(): boolean {
  return Boolean(document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], dialog[open]'))
}

function errorMessage(err: unknown, t: TranslateFn): string {
  if (err instanceof Error && err.message) return err.message
  return t('crm_demo.askAi.errors.failed', 'Something went wrong. Nothing was changed.')
}

function percent(value: number): string {
  return `${Number.isInteger(value) ? value : value.toFixed(1)}%`
}

function NavLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-foreground underline-offset-4 hover:underline">
      {label}
      <ArrowRight className="size-3.5" aria-hidden />
    </Link>
  )
}

function SourceNote({ source, t }: { source: 'scripted' | 'llm'; t: TranslateFn }) {
  if (source !== 'llm') return null
  return <p className="mt-2 text-xs text-muted-foreground">{t('crm_demo.askAi.source.llm', 'Request understood by the LLM')}</p>
}

function ProposalButtons({ onConfirm, confirmLabel, onCancel, busy, t }: { onConfirm: () => void; confirmLabel: string; onCancel: () => void; busy: boolean; t: TranslateFn }) {
  return (
    <div className="mt-3 flex items-center gap-2">
      <Button type="button" size="sm" onClick={onConfirm} disabled={busy}>
        {confirmLabel}
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={onCancel} disabled={busy}>
        {t('crm_demo.askAi.cancel', 'Cancel')}
      </Button>
    </div>
  )
}

function PrioritySummaryView({ summary, t }: { summary: PrioritySummary; t: TranslateFn }) {
  if (summary.count === 0) {
    return <p>{t('crm_demo.askAi.priorities.none', 'No leads need attention right now.')}</p>
  }
  const reasons = [
    summary.reasons.reply ? t('crm_demo.askAi.priorities.reasons.reply', '{count} unread customer replies', { count: summary.reasons.reply }) : null,
    summary.reasons.incomplete ? t('crm_demo.askAi.priorities.reasons.incomplete', '{count} incomplete requests', { count: summary.reasons.incomplete }) : null,
    summary.reasons.draft
      ? t('crm_demo.askAi.priorities.reasons.draft', '{count} drafts from {threshold} net', { count: summary.reasons.draft, threshold: formatMoney(summary.threshold, summary.currency) })
      : null,
  ].filter((value): value is string => Boolean(value))
  return (
    <div>
      <p>
        <b className="font-semibold">{t('crm_demo.askAi.priorities.count', '{count} leads need attention', { count: summary.count })}</b>
        {': '}
        {reasons.join(', ')}.
      </p>
      <ul className="mt-2 space-y-1 rounded-lg border border-border px-3 py-2">
        {summary.items.map((item) => (
          <li key={`${item.orderId}-${item.reason}`} className="flex items-baseline justify-between gap-3 text-xs">
            <span className="truncate font-medium text-foreground">{item.companyName}</span>
            <span className="shrink-0 text-muted-foreground">
              {item.reason === 'reply'
                ? t('crm_demo.askAi.priorities.item.reply', 'Customer replied')
                : item.reason === 'incomplete'
                  ? t('crm_demo.askAi.priorities.item.incomplete', 'Missing details')
                  : t('crm_demo.askAi.priorities.item.draft', 'Draft {amount}', { amount: formatMoney(item.quoteTotal, summary.currency) })}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function PricingProposalView({ proposal, t }: { proposal: PricingProposal; t: TranslateFn }) {
  return (
    <div>
      <strong className="font-semibold">{t('crm_demo.askAi.pricing.title', 'Cutting allowance')}</strong>
      <p className="mt-1 text-xs text-muted-foreground">{t('crm_demo.askAi.pricing.rule', 'Roof geometry & cutting → At or above')}</p>
      <p className="mt-1.5">
        {t('crm_demo.askAi.pricing.change', 'For roofs at or above {pitch}°, change {before} → {after}.', {
          pitch: proposal.pitch,
          before: percent(proposal.before),
          after: percent(proposal.after),
        })}
      </p>
      <div className="mt-2 rounded-lg border border-border px-3 py-2">
        <div className="text-xs text-muted-foreground">{t('crm_demo.askAi.pricing.sample', 'Next quote · 240 m², 35°, 12 m ridge, standing seam')}</div>
        <b className="font-semibold">
          {formatMoney(proposal.amountBefore, proposal.currency)} → {formatMoney(proposal.amountAfter, proposal.currency)}
        </b>
      </div>
      <p className="mt-1.5 text-muted-foreground">{t('crm_demo.askAi.pricing.note', 'Only future calculations use this rule. Issued quotes stay unchanged.')}</p>
    </div>
  )
}

function WorkflowProposalView({ t }: { t: TranslateFn }) {
  const rows: Array<[string, string]> = [
    [t('crm_demo.askAi.workflow.trigger', 'Trigger'), t('crm_demo.askAi.workflow.triggerValue', '3 business days after a quote is sent')],
    [t('crm_demo.askAi.workflow.condition', 'Condition'), t('crm_demo.askAi.workflow.conditionValue', 'No customer reply')],
    [t('crm_demo.askAi.workflow.action', 'Action'), t('crm_demo.askAi.workflow.actionValue', 'Prepare a reminder draft for the salesperson to approve')],
    [t('crm_demo.askAi.workflow.ends', 'Ends'), t('crm_demo.askAi.workflow.endsValue', 'When the customer replies')],
  ]
  return (
    <div>
      <strong className="font-semibold">{t('crm_demo.askAi.workflow.name', 'Quote follow-up')}</strong>
      <dl className="mt-2 space-y-1.5 rounded-lg border border-border px-3 py-2">
        {rows.map(([label, value]) => (
          <div key={label} className="grid grid-cols-3 gap-2 text-xs">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="col-span-2 text-foreground">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-2 rounded-lg bg-muted px-3 py-2 text-xs">
        <div className="mb-1 font-medium text-foreground">{t('crm_demo.askAi.workflow.sampleTitle', 'Sample reminder')}</div>
        <p className="whitespace-pre-line text-muted-foreground">
          {t(
            'crm_demo.askAi.workflow.sampleBody',
            'Hi Anna,\nJust checking in on quote Q-1048. Happy to adjust quantities or answer any questions about the allowance for cuts.\nBest regards,\nAlex Morgan',
          )}
        </p>
      </div>
      <p className="mt-1.5 text-muted-foreground">{t('crm_demo.askAi.workflow.note', 'No e-mail will be sent automatically.')}</p>
    </div>
  )
}

export default function CrmDemoAskAiWidget() {
  const t = useT()
  const router = useRouter()
  const entries = useConversation()
  const [open, setOpen] = React.useState(false)
  const [narrow, setNarrow] = React.useState(false)
  const [draft, setDraft] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const scrollRef = React.useRef<HTMLDivElement | null>(null)
  const closeRef = React.useRef<HTMLButtonElement | null>(null)
  const { runMutation, retryLastMutation } = useGuardedMutation<MutationContext>({
    contextId: 'crm-demo-ask-ai',
    blockedMessage: t('ui.forms.flash.saveBlocked', 'Save blocked by validation'),
  })
  const mutationContext = React.useMemo<MutationContext>(
    () => ({ formId: 'crm-demo-ask-ai', resourceKind: 'crm_demo.assistant', retryLastMutation }),
    [retryLastMutation],
  )

  const setPanelOpen = React.useCallback((next: boolean) => {
    panelOpen = next
    writeSession(CRM_DEMO_SESSION_KEYS.askAiOpen, next)
    setOpen(next)
  }, [])

  React.useEffect(() => {
    if (panelOpen === null) panelOpen = readSession<boolean>(CRM_DEMO_SESSION_KEYS.askAiOpen, false) === true
    setOpen(panelOpen)
    const onToggle = (event: Event) => {
      const detail = (event as CustomEvent<{ open?: boolean }>).detail
      const next = typeof detail?.open === 'boolean' ? detail.open : !panelOpen
      setPanelOpen(next)
    }
    const onReset = () => setConversation([])
    window.addEventListener('crm-demo:ask-ai', onToggle)
    window.addEventListener('crm-demo:reset', onReset)
    const media = window.matchMedia('(max-width: 1279px)')
    const syncNarrow = () => setNarrow(media.matches)
    syncNarrow()
    media.addEventListener('change', syncNarrow)
    return () => {
      window.removeEventListener('crm-demo:ask-ai', onToggle)
      window.removeEventListener('crm-demo:reset', onReset)
      media.removeEventListener('change', syncNarrow)
    }
  }, [setPanelOpen])

  React.useEffect(() => {
    window.dispatchEvent(new CustomEvent(CRM_DEMO_ASK_AI_STATE_EVENT, { detail: { open } }))
    if (!open) {
      document.body.removeAttribute('data-crm-demo-ask-ai')
      return
    }
    document.body.setAttribute('data-crm-demo-ask-ai', 'open')
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || isBlockingDialogOpen()) return
      event.preventDefault()
      setPanelOpen(false)
    }
    document.addEventListener('keydown', onKeyDown)
    closeRef.current?.focus({ preventScroll: true })
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.body.removeAttribute('data-crm-demo-ask-ai')
    }
  }, [open, setPanelOpen])

  React.useEffect(() => {
    const scroller = scrollRef.current
    if (scroller) scroller.scrollTop = scroller.scrollHeight
  }, [entries.length, open])

  const navigate = React.useCallback(
    (href: string) => {
      if (narrow) setPanelOpen(false)
      router.push(href)
    },
    [narrow, router, setPanelOpen],
  )

  const apply = React.useCallback(
    (input: AssistantApplyInput) =>
      runMutation({
        operation: () =>
          readApiResultOrThrow<AssistantApplyResult>('/api/crm_demo/assistant/apply', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(input),
          }),
        context: mutationContext,
        mutationPayload: input as unknown as Record<string, unknown>,
      }),
    [mutationContext, runMutation],
  )

  const handlePriorities = React.useCallback(
    async (reply: Extract<AssistantReply, { kind: 'priorities' }>) => {
      try {
        const result = await apply({ action: 'priorities' })
        if (result.action !== 'priorities') return
        appendEntries({ id: entryId(), type: 'priorities', created: result.created, applied: true, summary: result.summary, source: reply.source })
        window.dispatchEvent(new CustomEvent('crm-demo:priority-view'))
        navigate(PRIORITY_VIEW_PATH)
      } catch (err) {
        appendEntries(
          { id: entryId(), type: 'priorities', created: false, applied: false, summary: reply.summary, source: reply.source },
          { id: entryId(), type: 'error', message: errorMessage(err, t) },
        )
      }
    },
    [apply, navigate, t],
  )

  const ask = React.useCallback(
    async (message: string, intent?: SuggestionIntent) => {
      const text = message.trim()
      if (!text || busy) return
      resolveProposals()
      appendEntries({ id: entryId(), type: 'user', text })
      setBusy(true)
      try {
        const reply = await readApiResultOrThrow<AssistantReply>('/api/crm_demo/assistant', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(intent ? { message: text, intent } : { message: text }),
        })
        if (reply.kind === 'priorities') {
          await handlePriorities(reply)
          return
        }
        appendEntries({ id: entryId(), type: 'reply', reply, resolved: reply.kind !== 'workflow_proposal' && reply.kind !== 'pricing_proposal' })
        if (reply.kind === 'workflow_exists') navigate(WORKFLOW_DRAFTS_PATH)
      } catch (err) {
        appendEntries({ id: entryId(), type: 'error', message: errorMessage(err, t) })
      } finally {
        setBusy(false)
      }
    },
    [busy, handlePriorities, navigate, t],
  )

  const confirmProposal = React.useCallback(
    async (entry: Extract<ChatEntry, { type: 'reply' }>) => {
      if (busy) return
      setBusy(true)
      try {
        if (entry.reply.kind === 'workflow_proposal') {
          const result = await apply({ action: 'add_workflow' })
          resolveProposals()
          appendEntries({ id: entryId(), type: 'workflowCreated', created: result.action === 'add_workflow' ? result.created : true })
          window.dispatchEvent(new CustomEvent('crm-demo:workflows-updated'))
          navigate(WORKFLOW_DRAFTS_PATH)
          return
        }
        if (entry.reply.kind === 'pricing_proposal') {
          const { proposal } = entry.reply
          const result = await apply({ action: 'edit_pricing', key: 'high', value: proposal.after, rulesVersion: proposal.rulesVersion })
          resolveProposals()
          if (result.action === 'edit_pricing') appendEntries({ id: entryId(), type: 'pricingSaved', value: result.value, pitch: result.pitch })
          window.dispatchEvent(new CustomEvent('crm-demo:pricing-updated'))
          navigate(PRICING_ENGINE_PATH)
        }
      } catch (err) {
        resolveProposals()
        appendEntries({ id: entryId(), type: 'error', message: errorMessage(err, t) })
      } finally {
        setBusy(false)
      }
    },
    [apply, busy, navigate, t],
  )

  const cancelProposal = React.useCallback(() => {
    resolveProposals()
    appendEntries({ id: entryId(), type: 'cancelled' })
  }, [])

  const submitDraft = React.useCallback(() => {
    const text = draft.trim()
    if (!text) return
    setDraft('')
    void ask(text)
  }, [ask, draft])

  const renderEntry = (entry: ChatEntry) => {
    if (entry.type === 'user') {
      return (
        <div key={entry.id} className="flex justify-end">
          <div className="max-w-full rounded-2xl rounded-br-sm bg-muted px-3 py-2 text-sm text-foreground">{entry.text}</div>
        </div>
      )
    }
    let body: React.ReactNode = null
    if (entry.type === 'cancelled') body = <p>{t('crm_demo.askAi.cancelled', 'Cancelled. Nothing was changed.')}</p>
    else if (entry.type === 'error') body = <p className="text-status-error-text">{entry.message}</p>
    else if (entry.type === 'workflowCreated') {
      body = (
        <div>
          <strong className="font-semibold">{entry.created ? t('crm_demo.askAi.workflow.created', 'Draft created') : t('crm_demo.askAi.workflow.opened', 'Draft opened')}</strong>
          <p className="mt-1">{t('crm_demo.askAi.workflow.createdText', 'Quote follow-up is in Workflows → Drafts. It is disabled until you activate it, and your two active workflows are unchanged.')}</p>
          <NavLink href={WORKFLOW_DRAFTS_PATH} label={t('crm_demo.askAi.workflow.link', 'Open Workflows → Drafts')} />
        </div>
      )
    } else if (entry.type === 'pricingSaved') {
      body = (
        <div>
          <strong className="font-semibold">{t('crm_demo.askAi.pricing.saved', 'Pricing rule saved')}</strong>
          <p className="mt-1">
            {t('crm_demo.askAi.pricing.savedText', 'The new allowance is {value} for pitches from {pitch}°. Open a new order to see the effect.', {
              value: percent(entry.value),
              pitch: entry.pitch,
            })}
          </p>
          <NavLink href={PRICING_ENGINE_PATH} label={t('crm_demo.askAi.pricing.link', 'Open Pricing engine')} />
        </div>
      )
    } else if (entry.type === 'priorities') {
      body = (
        <div>
          <PrioritySummaryView summary={entry.summary} t={t} />
          {entry.applied ? (
            <>
              <p className="mt-2">
                {entry.created
                  ? t('crm_demo.askAi.priorities.added', 'I added Top priority under Deals. Changes to a deal appear there automatically.')
                  : t('crm_demo.askAi.priorities.refreshed', 'I refreshed Top priority under Deals. Changes to a deal appear there automatically.')}
              </p>
              <NavLink href={PRIORITY_VIEW_PATH} label={t('crm_demo.askAi.priorities.link', 'Open Top priority')} />
            </>
          ) : null}
          <SourceNote source={entry.source} t={t} />
        </div>
      )
    } else {
      const reply = entry.reply
      const pending = !entry.resolved
      if (reply.kind === 'workflow_proposal') {
        body = (
          <div>
            <WorkflowProposalView t={t} />
            {pending ? (
              <ProposalButtons busy={busy} t={t} confirmLabel={t('crm_demo.askAi.workflow.create', 'Create draft')} onConfirm={() => void confirmProposal(entry)} onCancel={cancelProposal} />
            ) : null}
            <SourceNote source={reply.source} t={t} />
          </div>
        )
      } else if (reply.kind === 'workflow_exists') {
        body = (
          <div>
            <p>{t('crm_demo.askAi.workflow.exists', 'Your follow-up draft is already in Workflows → Drafts. I opened it for review.')}</p>
            <NavLink href={WORKFLOW_DRAFTS_PATH} label={t('crm_demo.askAi.workflow.link', 'Open Workflows → Drafts')} />
            <SourceNote source={reply.source} t={t} />
          </div>
        )
      } else if (reply.kind === 'pricing_proposal') {
        body = (
          <div>
            <PricingProposalView proposal={reply.proposal} t={t} />
            {pending ? (
              <ProposalButtons busy={busy} t={t} confirmLabel={t('crm_demo.askAi.pricing.apply', 'Apply & save')} onConfirm={() => void confirmProposal(entry)} onCancel={cancelProposal} />
            ) : null}
            <SourceNote source={reply.source} t={t} />
          </div>
        )
      } else if (reply.kind === 'pricing_info') {
        body = (
          <div>
            <p>
              {reply.reason === 'unchanged'
                ? t('crm_demo.askAi.pricing.unchanged', 'The allowance is already {value} for roofs at or above {pitch}°.', { value: percent(reply.value ?? 0), pitch: reply.pitch })
                : reply.reason === 'invalid'
                  ? t('crm_demo.askAi.pricing.invalid', 'Choose a cutting allowance between 0% and 100% in steps of 0.1%.')
                  : reply.detail ?? t('crm_demo.askAi.pricing.rejected', 'This value would break the pricing rules.')}
            </p>
            <SourceNote source={reply.source} t={t} />
          </div>
        )
      } else if (reply.kind === 'unknown') {
        body = (
          <div>
            <p>{t('crm_demo.askAi.unknown.intro', 'This demo supports three actions:')}</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              {SUGGESTIONS.map((suggestion) => (
                <li key={suggestion.intent}>{t(suggestion.titleKey, suggestion.title)}</li>
              ))}
            </ul>
            <p className="mt-1 text-muted-foreground">{t('crm_demo.askAi.unknown.nothingChanged', 'Nothing was changed.')}</p>
            <SourceNote source={reply.source} t={t} />
          </div>
        )
      }
    }
    return (
      <div key={entry.id} className="flex items-start gap-2.5 text-sm leading-relaxed text-foreground">
        <Sparkles className="mt-1 size-4 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0 flex-1">{body}</div>
      </div>
    )
  }

  return (
    <>
      <style>{PANEL_CSS}</style>
      {open && narrow ? (
        <div aria-hidden className="fixed inset-0 z-overlay bg-foreground/20" onClick={() => setPanelOpen(false)} />
      ) : null}
      <aside
        id="crm-demo-ask-ai"
        data-crm-demo-ask-ai
        aria-label={t('crm_demo.askAi.title', 'Ask AI')}
        hidden={!open}
        className={cn('fixed right-0 z-overlay w-full max-w-sm flex-col border-l border-border bg-background', open ? 'flex' : 'hidden', narrow && 'shadow-xl')}
      >
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-border pl-5 pr-3">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <Sparkles className="size-4" aria-hidden />
            {t('crm_demo.askAi.title', 'Ask AI')}
          </h2>
          <div className="flex items-center gap-0.5">
            <IconButton
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setConversation([])}
              aria-label={t('crm_demo.askAi.clear', 'Clear conversation')}
              title={t('crm_demo.askAi.clear', 'Clear conversation')}
            >
              <RotateCcw aria-hidden />
            </IconButton>
            <IconButton
              ref={closeRef}
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setPanelOpen(false)}
              aria-label={t('crm_demo.askAi.close', 'Close Ask AI')}
              title={t('crm_demo.askAi.close', 'Close Ask AI')}
            >
              <PanelRightClose aria-hidden />
            </IconButton>
          </div>
        </div>

        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <div className="mb-3">
            <h3 className="text-sm font-semibold">{t('crm_demo.askAi.heading', 'How can I help?')}</h3>
            <p className="text-xs text-muted-foreground">{t('crm_demo.askAi.subheading', 'Choose an action or ask in your own words.')}</p>
          </div>
          <div className="grid gap-2">
            {SUGGESTIONS.map((suggestion) => {
              const Icon = suggestion.icon
              const title = t(suggestion.titleKey, suggestion.title)
              return (
                <button
                  key={suggestion.intent}
                  type="button"
                  disabled={busy}
                  onClick={() => void ask(title, suggestion.intent)}
                  className="flex w-full items-start gap-2.5 rounded-lg border border-border bg-background p-3 text-left transition-colors hover:border-ring hover:bg-muted disabled:opacity-60"
                >
                  <Icon className="mt-0.5 size-4 shrink-0 text-foreground" />
                  <span className="min-w-0 flex-1">
                    <b className="block text-sm font-medium">{title}</b>
                    <small className="mt-0.5 block text-xs text-muted-foreground">{t(suggestion.detailKey, suggestion.detail)}</small>
                  </span>
                  <ArrowUpRight className="size-4 shrink-0 text-muted-foreground" />
                </button>
              )
            })}
          </div>
          <div role="log" aria-live="polite" className="mt-5 space-y-4">
            {entries.map(renderEntry)}
            {busy ? <p className="pl-6 text-xs text-muted-foreground">{t('crm_demo.askAi.thinking', 'Working on it…')}</p> : null}
          </div>
        </div>

        <div className="shrink-0 px-4 pb-4 pt-2">
          <div className="rounded-xl border border-input p-3 shadow-xs focus-within:border-foreground">
            <textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault()
                  submitDraft()
                }
              }}
              rows={2}
              maxLength={400}
              aria-label={t('crm_demo.askAi.inputLabel', 'Ask AI a question')}
              placeholder={t('crm_demo.askAi.placeholder', 'Ask about your CRM…')}
              className="min-h-10 w-full resize-none border-0 bg-transparent p-0 text-sm outline-none placeholder:text-muted-foreground"
            />
            <div className="flex items-center justify-between">
              <small className="text-xs text-muted-foreground">{t('crm_demo.askAi.footer', '3 demo actions')}</small>
              <IconButton
                type="button"
                variant="primary"
                size="sm"
                disabled={!draft.trim() || busy}
                onClick={submitDraft}
                aria-label={t('crm_demo.askAi.send', 'Send prompt')}
              >
                <ArrowUp aria-hidden />
              </IconButton>
            </div>
          </div>
        </div>
      </aside>
    </>
  )
}
