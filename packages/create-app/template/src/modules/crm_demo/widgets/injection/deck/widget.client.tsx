"use client"

import * as React from 'react'
import { usePathname } from 'next/navigation'
import { Check, Pause, Play, Presentation, RotateCcw, Sparkles, StepForward } from 'lucide-react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { cn } from '@open-mercato/shared/lib/utils'
import { readApiResultOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { useGuardedMutation } from '@open-mercato/ui/backend/injection/useGuardedMutation'
import { useConfirmDialog } from '@open-mercato/ui/backend/confirm-dialog'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { Button } from '@open-mercato/ui/primitives/button'
import { SimpleTooltip } from '@open-mercato/ui/primitives/tooltip'
import { SegmentedControl, SegmentedControlItem } from '@open-mercato/ui/primitives/segmented-control'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@open-mercato/ui/primitives/dialog'
import {
  getDemoState,
  openDemoDialog,
  refreshDemoState,
  requestBoardRefresh,
  runDemoAction,
  setDemoState,
  subscribeDemoState,
  toggleAskAi,
  useDemoState,
} from '../../../components/demoStore'
import { isProcessingStep } from '../../../components/crmDemoFormat'
import { ORDER_STEPS, stepIndex } from '../../../lib/constants'
import { CRM_DEMO_ASK_AI_STATE_EVENT, CRM_DEMO_SESSION_KEYS } from '../../../lib/theme'
import type { AgentMode, DemoState, OrderSummary } from '../../../lib/types'

const TICK_MS = 400
const IDLE_MS = 3000
const PIPELINE_PATH = '/backend/customers/deals/pipeline'
const TIMELINE_STEPS = ORDER_STEPS.filter((step) => step.key !== 'sent')

type MutationContext = { formId: string; resourceKind: string; retryLastMutation: () => Promise<boolean> }

const DECK_CSS = [
  '[data-crm-demo-deck]{left:0}',
  '@media (min-width:1024px){[data-crm-demo-deck]{left:var(--app-content-offset,0px)}}',
  'body[data-crm-demo-deck="on"] #main-content{padding-bottom:6rem}',
  'body[data-crm-demo-deck="on"] [data-kanban-part="quick-add"],body[data-crm-demo-deck="on"] [data-kanban-part="add-stage"],body[data-crm-demo-deck="on"] [data-kanban-part="filters"]{display:none}',
].join('\n')

const GUIDE_POINTS: Array<{ key: string; title: string; text: string }> = [
  { key: 'deals', title: 'Start in Deals', text: '“Here’s our sales inbox. Northline still needs to confirm the roof pitch, Forma Studio the roof area. Let’s see what happens when a customer gives us everything we need.”' },
  { key: 'pricing', title: 'Show the pricing engine', text: 'Open Pricing engine: rates for Standing seam steel, the 200 m² volume threshold, and in Roof geometry & cutting the 30° pitch threshold with a 10% allowance. “Our team sets the rules, the estimator runs them.”' },
  { key: 'order', title: 'Click New order', text: 'Alder Construction #1048 appears in New requests. Open the card to show Anna’s e-mail and the AI activity: 240 m², 35°, 12 m ridge, delivery to Utrecht. Pause if you need time.' },
  { key: 'quote', title: 'Open the quote link', text: 'After about 6 s the Q-1048 link appears while the reply is still being written. 264 m² × 30 EUR + ridge + delivery = 8 316 EUR net.' },
  { key: 'review', title: 'Review & send', text: 'When the card reaches Drafts ready, click Draft ready, compare with the original e-mail, check Q-1048.pdf, edit the last sentence and Approve & send. “I control what goes out.”' },
  { key: 'busy', title: 'Show a busy inbox', text: 'Click New order about once a second, 8–11 times. Watch the counters below. Review one draft while the others keep moving, then approve only that one.' },
  { key: 'workflows', title: 'Explore Workflows', text: 'Compare the complete and missing-data paths of New deal intake. In Quote monitoring pick Q-1048 and simulate the customer reply – leave it unread.' },
  { key: 'askAi', title: 'Open Ask AI', text: 'Which leads need attention? creates Top priority. Add a workflow drafts Quote follow-up. Edit pricing engine previews 10% → 12% (8 316 → 8 466 EUR) before Apply & save.' },
  { key: 'controls', title: 'Finish with the controls', text: 'Show Integrations and cell-level Permissions. Reset demo restores the six starting cards and keeps saved pricing rules.' },
]

function isRunning(state: DemoState | null): boolean {
  return Boolean(state && !state.paused && state.orders.some((order) => isProcessingStep(order.step)))
}

function hasProcessing(state: DemoState | null): boolean {
  return Boolean(state && state.orders.some((order) => isProcessingStep(order.step)))
}

function newestFirst(a: OrderSummary, b: OrderSummary): number {
  if (b.orderNumber !== a.orderNumber) return b.orderNumber - a.orderNumber
  return b.createdAt.localeCompare(a.createdAt)
}

function timelineOrder(state: DemoState | null): OrderSummary | null {
  if (!state) return null
  const generated = state.orders.filter((order) => order.kind === 'generated').sort(newestFirst)
  return generated.find((order) => isProcessingStep(order.step)) ?? generated[0] ?? null
}

function stageSignature(state: DemoState | null): Map<string, string> {
  const map = new Map<string, string>()
  for (const order of state?.orders ?? []) map.set(order.id, order.stage)
  return map
}

function stagesChanged(previous: Map<string, string>, next: Map<string, string>): boolean {
  if (previous.size !== next.size) return true
  for (const [id, stage] of next) {
    if (previous.get(id) !== stage) return true
  }
  return false
}

function useDemoClock(enabled: boolean) {
  React.useEffect(() => {
    if (!enabled) return
    let disposed = false
    let busy = false
    let mode: 'fast' | 'slow' | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    let autoPaused = false

    const schedule = (delay: number, nextMode: 'fast' | 'slow') => {
      if (timer) clearTimeout(timer)
      mode = nextMode
      timer = setTimeout(run, delay)
    }
    const scheduleNext = () => {
      if (disposed) return
      if (isRunning(getDemoState()) && !document.hidden) schedule(TICK_MS, 'fast')
      else schedule(IDLE_MS, 'slow')
    }
    async function run() {
      if (disposed || busy) return
      busy = true
      mode = null
      try {
        if (isRunning(getDemoState()) && !document.hidden) await runDemoAction('/api/crm_demo/runner/tick')
        else await refreshDemoState()
      } finally {
        busy = false
      }
      scheduleNext()
    }

    const unsubscribe = subscribeDemoState(() => {
      if (mode === 'slow' && !busy && !document.hidden && isRunning(getDemoState())) schedule(0, 'fast')
    })

    const onVisibility = () => {
      if (document.hidden) {
        if (isRunning(getDemoState())) {
          autoPaused = true
          void runDemoAction('/api/crm_demo/runner/pause')
        }
        return
      }
      if (autoPaused) {
        autoPaused = false
        void runDemoAction('/api/crm_demo/runner/resume').then(() => {
          if (!busy) schedule(0, 'fast')
        })
      } else if (!busy) {
        schedule(0, 'slow')
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    scheduleNext()
    return () => {
      disposed = true
      if (timer) clearTimeout(timer)
      unsubscribe()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [enabled])
}

function useBoardRefreshOnStageChange() {
  React.useEffect(() => {
    let previous = stageSignature(getDemoState())
    let initialized = getDemoState() !== null
    return subscribeDemoState(() => {
      const state = getDemoState()
      if (!state) return
      const next = stageSignature(state)
      if (initialized && stagesChanged(previous, next)) {
        requestBoardRefresh()
        window.dispatchEvent(new CustomEvent('om:refresh-kanban'))
      }
      previous = next
      initialized = true
    })
  }, [])
}

function usePendingReplyDialog(ready: boolean) {
  const pathname = usePathname()
  React.useEffect(() => {
    if (!ready || !pathname?.startsWith(PIPELINE_PATH)) return
    let orderId: string | null = null
    try {
      orderId = window.sessionStorage.getItem(CRM_DEMO_SESSION_KEYS.pendingReply)
    } catch {
      orderId = null
    }
    if (!orderId) return
    const id = orderId
    const handle = window.setTimeout(() => {
      try {
        window.sessionStorage.removeItem(CRM_DEMO_SESSION_KEYS.pendingReply)
      } catch {
        // ignore storage failures
      }
      openDemoDialog('reply', id)
    }, 900)
    return () => window.clearTimeout(handle)
  }, [pathname, ready])
}

function useAskAiOpenState(): boolean {
  const [open, setOpen] = React.useState(false)
  React.useEffect(() => {
    const onState = (event: Event) => {
      const detail = (event as CustomEvent<{ open?: boolean }>).detail
      setOpen(Boolean(detail?.open))
    }
    window.addEventListener(CRM_DEMO_ASK_AI_STATE_EVENT, onState)
    return () => window.removeEventListener(CRM_DEMO_ASK_AI_STATE_EVENT, onState)
  }, [])
  return open
}

export default function CrmDemoDeckWidget() {
  const t = useT()
  const state = useDemoState()
  const [unavailable, setUnavailable] = React.useState(false)
  const [loaded, setLoaded] = React.useState(false)
  const [guideOpen, setGuideOpen] = React.useState(false)
  const [busyAction, setBusyAction] = React.useState<string | null>(null)
  const guidePausedRef = React.useRef(false)
  const askAiOpen = useAskAiOpenState()
  const { confirm, ConfirmDialogElement } = useConfirmDialog()
  const { runMutation, retryLastMutation } = useGuardedMutation<MutationContext>({
    contextId: 'crm-demo-deck',
    blockedMessage: t('ui.forms.flash.saveBlocked', 'Save blocked by validation'),
  })
  const mutationContext = React.useMemo<MutationContext>(
    () => ({ formId: 'crm-demo-deck', resourceKind: 'crm_demo.runner', retryLastMutation }),
    [retryLastMutation],
  )

  React.useEffect(() => {
    let cancelled = false
    void refreshDemoState().then((next) => {
      if (cancelled) return
      if (!next) setUnavailable(true)
      setLoaded(true)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const visible = loaded && !unavailable && state !== null
  useDemoClock(visible)
  useBoardRefreshOnStageChange()
  usePendingReplyDialog(visible)

  React.useEffect(() => {
    if (!visible) return
    document.body.setAttribute('data-crm-demo-deck', 'on')
    return () => document.body.removeAttribute('data-crm-demo-deck')
  }, [visible])

  const runAction = React.useCallback(
    async (key: string, path: string, body?: unknown, method: 'POST' | 'PUT' = 'POST') => {
      if (busyAction) return
      setBusyAction(key)
      try {
        const next = await runMutation({
          operation: () =>
            readApiResultOrThrow<DemoState>(path, {
              method,
              headers: { 'content-type': 'application/json' },
              body: body === undefined ? undefined : JSON.stringify(body),
            }),
          context: mutationContext,
          mutationPayload: { action: key },
        })
        if (next && Array.isArray(next.orders)) setDemoState(next)
        else await refreshDemoState()
      } catch (err) {
        const message = err instanceof Error && err.message ? err.message : t('crm_demo.deck.errors.actionFailed', 'The demo action failed.')
        flash(message, 'error')
      } finally {
        setBusyAction(null)
      }
    },
    [busyAction, mutationContext, runMutation, t],
  )

  const handlePauseResume = React.useCallback(() => {
    if (!state) return
    void runAction(state.paused ? 'resume' : 'pause', state.paused ? '/api/crm_demo/runner/resume' : '/api/crm_demo/runner/pause')
  }, [runAction, state])

  const handleStep = React.useCallback(() => {
    void runAction('step', '/api/crm_demo/runner/step')
  }, [runAction])

  const handleReset = React.useCallback(async () => {
    const ok = await confirm({
      title: t('crm_demo.deck.reset.title', 'Reset the demo?'),
      text: t(
        'crm_demo.deck.reset.text',
        'Removes added orders, restores the six starting cards and numbering, clears Ask AI, the workflow draft and Top priority. Saved pricing rules are kept.',
      ),
      confirmText: t('crm_demo.deck.reset.confirm', 'Reset demo'),
      cancelText: t('crm_demo.deck.reset.cancel', 'Cancel'),
      variant: 'destructive',
    })
    if (!ok) return
    await runAction('reset', '/api/crm_demo/runner/reset')
    try {
      window.sessionStorage.removeItem(CRM_DEMO_SESSION_KEYS.askAiConversation)
    } catch {
      // ignore storage failures
    }
    window.dispatchEvent(new CustomEvent('crm-demo:reset'))
    requestBoardRefresh()
    window.dispatchEvent(new CustomEvent('om:refresh-kanban'))
  }, [confirm, runAction, t])

  const handleAgentMode = React.useCallback(
    (value: string) => {
      if (!state || (value !== 'scripted' && value !== 'llm') || value === state.agentMode) return
      void runAction('agentMode', '/api/crm_demo/settings/agent-mode', { mode: value as AgentMode }, 'PUT')
    },
    [runAction, state],
  )

  const openGuide = React.useCallback(() => {
    setGuideOpen(true)
    if (isRunning(getDemoState())) {
      guidePausedRef.current = true
      void runDemoAction('/api/crm_demo/runner/pause')
    }
  }, [])

  const handleGuideChange = React.useCallback((open: boolean) => {
    setGuideOpen(open)
    if (!open && guidePausedRef.current) {
      guidePausedRef.current = false
      void runDemoAction('/api/crm_demo/runner/resume')
    }
  }, [])

  if (!visible || !state) return <>{ConfirmDialogElement}</>

  const processing = hasProcessing(state)
  const processingCount = state.orders.filter((order) => isProcessingStep(order.step)).length
  const order = timelineOrder(state)
  const currentIndex = order ? stepIndex(order.step) : -1
  const stateLabel = processing
    ? state.paused
      ? t('crm_demo.deck.state.paused', 'Paused')
      : processingCount === 1
        ? t('crm_demo.deck.state.processingOne', 'Processing 1 order')
        : t('crm_demo.deck.state.processingMany', 'Processing {count} orders', { count: processingCount })
    : t('crm_demo.deck.state.idle', 'Idle')
  const counters: Array<{ key: string; label: string; value: number }> = [
    { key: 'quotes', label: t('crm_demo.deck.counters.quotesCreated', 'Quotes created'), value: state.counters.quotesCreated },
    { key: 'processing', label: t('crm_demo.deck.counters.processing', 'Processing'), value: state.counters.processing },
    { key: 'drafts', label: t('crm_demo.deck.counters.draftsReady', 'Drafts ready'), value: state.counters.draftsReady },
    { key: 'sent', label: t('crm_demo.deck.counters.sent', 'Sent'), value: state.counters.sent },
  ]
  const llmDisabledHint = t('crm_demo.deck.agentMode.llmUnavailable', 'Configure an AI provider (OM_AI_PROVIDER / API key) to use the real LLM.')

  return (
    <>
      <style>{DECK_CSS}</style>
      <footer
        data-crm-demo-deck
        aria-label={t('crm_demo.deck.label', 'Demo controls')}
        className="fixed bottom-0 right-0 z-sticky border-t border-border bg-background"
      >
        <div className="flex h-16 items-center gap-4 pl-4 pr-20 lg:gap-6 lg:pl-6">
          <div className="flex min-w-0 shrink-0 items-center gap-2.5 text-sm" role="status" aria-live="polite">
            <span
              aria-hidden
              className={cn(
                'size-2 shrink-0 rounded-full ring-4 ring-muted',
                processing && !state.paused ? 'bg-foreground animate-pulse' : 'bg-muted-foreground',
              )}
            />
            <strong className="whitespace-nowrap font-medium text-foreground">{stateLabel}</strong>
            {order && processing ? (
              <span className="hidden truncate text-xs text-muted-foreground sm:inline min-[1800px]:hidden">{t(`crm_demo.deck.steps.${order.step}`, order.stepLabel)}</span>
            ) : null}
          </div>

          <ol className="hidden min-w-0 flex-1 items-center overflow-hidden min-[1800px]:flex" aria-label={t('crm_demo.deck.timeline', 'Latest order progress')}>
            {TIMELINE_STEPS.map((step, index) => {
              const done = order !== null && (index < currentIndex || (step.key === 'draft' && currentIndex >= index))
              const active = order !== null && !done && index === currentIndex
              return (
                <li key={step.key} className={cn('flex items-center gap-1.5 whitespace-nowrap text-xs', index > 0 && 'min-w-10 flex-1', active && 'min-w-28 overflow-hidden')}>
                  {index > 0 ? <span aria-hidden className={cn('mx-1.5 h-px min-w-2 flex-1', done || active ? 'bg-foreground' : 'bg-border')} /> : null}
                  <span
                    className={cn(
                      'inline-grid size-5 shrink-0 place-items-center rounded-full border text-overline',
                      done
                        ? 'border-foreground bg-foreground text-background'
                        : active
                          ? 'border-foreground text-foreground ring-2 ring-muted'
                          : 'border-input text-muted-foreground',
                    )}
                  >
                    {done ? <Check className="size-3" aria-hidden /> : index + 1}
                  </span>
                  <span className={cn('hidden min-[2200px]:inline', done || active ? 'font-medium text-foreground' : 'text-muted-foreground')}>
                    {t(`crm_demo.deck.steps.${step.key}`, step.label)}
                  </span>
                  {active ? (
                    <span className="truncate text-foreground min-[2200px]:hidden">{t(`crm_demo.deck.steps.${step.key}`, step.label)}</span>
                  ) : null}
                </li>
              )
            })}
          </ol>

          <ul className="hidden shrink-0 items-center gap-4 lg:flex" aria-label={t('crm_demo.deck.counters.label', 'Orders added in this demo')}>
            {counters.map((counter) => (
              <li key={counter.key} className="flex items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground">
                <b className="text-sm font-semibold text-foreground">{counter.value}</b>
                {counter.label}
              </li>
            ))}
          </ul>

          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!processing || busyAction !== null}
              onClick={handlePauseResume}
              aria-label={state.paused ? t('crm_demo.deck.resume', 'Resume') : t('crm_demo.deck.pause', 'Pause')}
            >
              {state.paused ? <Play aria-hidden /> : <Pause aria-hidden />}
              <span className="hidden lg:inline">{state.paused ? t('crm_demo.deck.resume', 'Resume') : t('crm_demo.deck.pause', 'Pause')}</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!processing || busyAction !== null}
              onClick={handleStep}
              aria-label={t('crm_demo.deck.nextStep', 'Next step')}
            >
              <StepForward aria-hidden />
              <span className="hidden lg:inline">{t('crm_demo.deck.nextStep', 'Next step')}</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="hidden sm:inline-flex"
              disabled={busyAction !== null}
              onClick={() => void handleReset()}
              aria-label={t('crm_demo.deck.reset.button', 'Reset demo')}
              title={t('crm_demo.deck.reset.button', 'Reset demo')}
            >
              <RotateCcw aria-hidden />
              <span className="hidden min-[2200px]:inline">{t('crm_demo.deck.reset.button', 'Reset demo')}</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="hidden sm:inline-flex"
              onClick={openGuide}
              aria-label={t('crm_demo.deck.guide.button', 'Demo guide')}
              title={t('crm_demo.deck.guide.button', 'Demo guide')}
            >
              <Presentation aria-hidden />
              <span className="hidden min-[2200px]:inline">{t('crm_demo.deck.guide.button', 'Demo guide')}</span>
            </Button>
            <SegmentedControl
              size="sm"
              className="hidden lg:inline-flex"
              value={state.agentMode}
              onValueChange={handleAgentMode}
              disabled={busyAction !== null}
              aria-label={t('crm_demo.deck.agentMode.label', 'Estimator agent')}
            >
              <SegmentedControlItem value="scripted" className="px-2.5 text-xs">
                {t('crm_demo.deck.agentMode.scripted', 'Scripted agent')}
              </SegmentedControlItem>
              <SimpleTooltip content={state.llmAvailable ? null : llmDisabledHint} side="top">
                <span className="inline-flex">
                  <SegmentedControlItem value="llm" className="px-2.5 text-xs" disabled={!state.llmAvailable}>
                    {t('crm_demo.deck.agentMode.llm', 'Real LLM')}
                  </SegmentedControlItem>
                </span>
              </SimpleTooltip>
            </SegmentedControl>
            <Button
              type="button"
              variant={askAiOpen ? 'default' : 'outline'}
              size="sm"
              aria-pressed={askAiOpen}
              aria-controls="crm-demo-ask-ai"
              onClick={() => toggleAskAi()}
            >
              <Sparkles aria-hidden />
              {t('crm_demo.deck.askAi', 'Ask AI')}
            </Button>
          </div>
        </div>
      </footer>

      <Dialog open={guideOpen} onOpenChange={handleGuideChange}>
        <DialogContent
          className="max-w-xl"
          onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
              event.preventDefault()
              handleGuideChange(false)
            }
          }}
        >
          <DialogHeader leading={<Presentation className="size-5" aria-hidden />}>
            <DialogTitle>{t('crm_demo.deck.guide.title', 'Demo guide')}</DialogTitle>
          </DialogHeader>
          <div className="max-h-96 space-y-4 overflow-y-auto pr-1 text-sm">
            <p className="text-muted-foreground">
              {t(
                'crm_demo.deck.guide.intro',
                'Each New order starts its own ~9 second workflow. Pause stops all active orders, Next step advances each one once and keeps playback paused. Opening this guide or hiding the tab pauses the demo.',
              )}
            </p>
            <ol className="space-y-3">
              {GUIDE_POINTS.map((point, index) => (
                <li key={point.key} className="flex gap-3">
                  <span className="inline-grid size-5 shrink-0 place-items-center rounded-full bg-foreground text-overline text-background">
                    {index + 1}
                  </span>
                  <div className="min-w-0">
                    <b className="font-medium text-foreground">{t(`crm_demo.deck.guide.points.${point.key}.title`, point.title)}</b>
                    <p className="mt-0.5 text-muted-foreground">{t(`crm_demo.deck.guide.points.${point.key}.text`, point.text)}</p>
                  </div>
                </li>
              ))}
            </ol>
            <p className="rounded-lg border border-border bg-muted px-3 py-2 text-xs text-muted-foreground">
              {t('crm_demo.deck.guide.note', 'Fictional customers with .example addresses. No real e-mails are sent.')}
            </p>
          </div>
          <DialogFooter>
            <Button type="button" onClick={() => handleGuideChange(false)}>
              {t('crm_demo.deck.guide.close', 'Got it')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {ConfirmDialogElement}
    </>
  )
}
