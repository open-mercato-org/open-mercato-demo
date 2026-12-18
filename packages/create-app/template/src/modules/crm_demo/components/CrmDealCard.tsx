"use client"

import * as React from 'react'
import { useRouter } from 'next/navigation'
import { useDraggable } from '@dnd-kit/core'
import { ArrowUpRight, CheckCheck, ChevronRight, Clock, FileText, Loader2, MailOpen, Pause, Reply, Sparkles } from 'lucide-react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { cn } from '@open-mercato/shared/lib/utils'
import { Button } from '@open-mercato/ui/primitives/button'
import type { DealCardProps } from '@open-mercato/core/modules/customers/backend/customers/deals/pipeline/components/DealCard'
import { GENERATED_REQUEST, stepIndex } from '../lib/constants'
import type { OrderSummary } from '../lib/types'
import { getDemoState, openDemoDialog, refreshDemoState, useDemoState, useOrderForDeal } from './demoStore'
import { formatMoney, isProcessingStep, readOrderSummary, relativeAge } from './crmDemoFormat'

export type CrmDealCardProps = DealCardProps & { order: OrderSummary }

const stopPointerDown = (event: React.PointerEvent) => {
  event.stopPropagation()
}

function StatusIcon({ order, paused }: { order: OrderSummary; paused: boolean }) {
  if (order.hasUnreadReply) return <Reply className="size-4" aria-hidden="true" />
  if (order.step === 'sent') return <CheckCheck className="size-4" aria-hidden="true" />
  if (order.step === 'draft') return <MailOpen className="size-4" aria-hidden="true" />
  if (isProcessingStep(order.step)) {
    return paused
      ? <Pause className="size-4" aria-hidden="true" />
      : <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden="true" />
  }
  return <Clock className="size-4" aria-hidden="true" />
}

export function CrmDealCard({
  deal,
  order,
  selected,
  bulkSelectionActive = false,
  isActiveDrag = false,
  canDrag = true,
  onToggleSelect,
}: CrmDealCardProps): React.ReactElement {
  const t = useT()
  const router = useRouter()
  const paused = useDemoState()?.paused ?? false
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: deal.id,
    data: { type: 'deal' },
    disabled: !canDrag,
  })
  const dimmed = isActiveDrag || isDragging
  const processing = isProcessingStep(order.step)
  const featured = order.kind === 'generated' && (processing || order.step === 'draft')
  const stepText = t(`crm_demo.steps.${order.step}`, order.stepLabel)
  const statusText = order.step === 'waiting'
    ? order.missing.includes('pitchDeg')
      ? t('crm_demo.card.waitingPitch', 'Waiting for pitch')
      : order.missing.includes('areaM2')
        ? t('crm_demo.card.waitingDimensions', 'Waiting for dimensions')
        : t('crm_demo.card.waitingDetails', 'Waiting for details')
    : stepText

  const handleCardClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement
    if (target.closest('[data-card-action="true"]')) return
    if (bulkSelectionActive) {
      onToggleSelect(deal.id)
      return
    }
    openDemoDialog('request', order.id)
  }

  const openQuote = (event: React.MouseEvent) => {
    event.stopPropagation()
    router.push(`/backend/crm-demo/quotes?order=${encodeURIComponent(order.id)}`)
  }

  const openFollowUp = (event: React.MouseEvent) => {
    event.stopPropagation()
    if (order.hasUnreadReply) openDemoDialog('reply', order.id)
    else if (order.step === 'draft') openDemoDialog('draft', order.id)
    else openDemoDialog('sent', order.id)
  }

  const showQuote = order.quoteNumber && order.quoteTotal !== null && order.step !== 'waiting'
  const showFacts = !showQuote && order.kind === 'generated' && processing && stepIndex(order.step) > stepIndex('extract')
  const interactive = order.hasUnreadReply || order.step === 'draft' || order.step === 'sent'
  const age = relativeAge(t, order)
  const idLabel = order.kind === 'generated' ? `#${order.orderNumber}` : null

  const followUpLabel = order.hasUnreadReply
    ? t('crm_demo.card.customerReplied', 'Customer replied')
    : order.step === 'draft'
      ? t('crm_demo.card.draftReady', 'Draft ready')
      : order.step === 'sent'
        ? t('crm_demo.card.quoteSent', 'Quote sent')
        : statusText

  return (
    <div
      ref={setNodeRef}
      {...(canDrag ? attributes : undefined)}
      {...(canDrag ? listeners : undefined)}
      aria-label={t('crm_demo.card.aria', 'Open request from {company}', { company: order.companyName })}
      onClick={handleCardClick}
      data-crm-demo-card={order.id}
      className={cn(
        'group relative flex w-full min-w-0 flex-col overflow-hidden rounded-xl border bg-card text-left shadow-xs transition-shadow hover:shadow-sm',
        featured ? 'border-foreground' : 'border-border hover:border-input',
        dimmed ? 'cursor-grabbing opacity-30' : canDrag ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer',
        selected ? 'ring-2 ring-ring' : '',
      )}
    >
      <div className="px-4 pt-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span
              className={cn(
                'grid size-10 shrink-0 place-items-center rounded-lg border text-sm font-semibold',
                featured ? 'border-foreground bg-foreground text-background' : 'border-border bg-muted text-muted-foreground',
              )}
              aria-hidden="true"
            >
              {order.companyName.slice(0, 1).toUpperCase()}
            </span>
            <div className="flex min-w-0 flex-col">
              <strong className="truncate text-sm font-semibold text-foreground">{order.companyName}</strong>
              <span className="truncate text-xs text-muted-foreground">{order.contactName}</span>
            </div>
          </div>
          <span className="shrink-0 whitespace-nowrap text-xs leading-5 text-muted-foreground">
            {idLabel ? `${idLabel} · ${age}` : age}
          </span>
        </div>
        <div className="mt-4 text-sm font-medium leading-snug text-foreground">{order.subject}</div>
      </div>

      <div className="mx-4 mb-3.5 mt-1.5 min-h-5 text-sm leading-6 text-muted-foreground">
        {showQuote ? (
          <div data-card-action="true" onPointerDown={stopPointerDown} className="flex items-center justify-between gap-2">
            <Button
              type="button"
              variant="ghost"
              size="2xs"
              onClick={openQuote}
              className="h-auto gap-1 px-0 py-0 text-sm font-normal text-muted-foreground hover:bg-transparent hover:text-foreground"
              aria-label={t('crm_demo.card.openQuote', 'Open quote {number}', { number: order.quoteNumber ?? '' })}
            >
              <FileText className="size-3.5" aria-hidden="true" />
              <span className="border-b border-input leading-4 group-hover:border-foreground">{order.quoteNumber}</span>
              <ArrowUpRight className="size-3" aria-hidden="true" />
            </Button>
            <b className="text-sm font-semibold tabular-nums text-foreground">{formatMoney(order.quoteTotal)}</b>
          </div>
        ) : showFacts ? (
          <div className="flex items-center gap-2">
            <span>{GENERATED_REQUEST.areaM2} m²</span>
            <i className="block size-1 rounded-full bg-muted-foreground" aria-hidden="true" />
            <span>{GENERATED_REQUEST.pitchDeg}°</span>
            <i className="block size-1 rounded-full bg-muted-foreground" aria-hidden="true" />
            <span>{order.city || GENERATED_REQUEST.city}</span>
          </div>
        ) : (
          <div className="truncate">{order.excerpt}</div>
        )}
      </div>

      {interactive ? (
        <div data-card-action="true" onPointerDown={stopPointerDown} className="border-t border-border">
          <Button
            type="button"
            variant="ghost"
            onClick={openFollowUp}
            className={cn(
              'flex h-11 w-full items-center justify-between rounded-none px-4 text-sm',
              order.hasUnreadReply ? 'bg-foreground font-semibold text-background hover:bg-foreground/90 hover:text-background' : 'font-medium text-foreground hover:bg-muted',
              featured && !order.hasUnreadReply ? 'bg-foreground text-background hover:bg-foreground/90 hover:text-background' : '',
            )}
          >
            <span className="flex items-center gap-2">
              <StatusIcon order={order} paused={paused} />
              {followUpLabel}
            </span>
            <ChevronRight className="size-4 opacity-70" aria-hidden="true" />
          </Button>
        </div>
      ) : processing ? (
        <div className="relative flex min-h-11 items-center justify-between border-t border-border px-4 text-sm font-medium text-foreground" aria-live="polite">
          <span className="flex items-center gap-2">
            <StatusIcon order={order} paused={paused} />
            <span>{paused ? t('crm_demo.card.paused', 'Paused') : `${statusText}…`}</span>
          </span>
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            <Sparkles className="size-3" aria-hidden="true" />
            {order.agentMode === 'llm' ? t('crm_demo.card.llm', 'LLM') : t('crm_demo.card.ai', 'AI')}
          </span>
          <span className="absolute inset-x-0 bottom-0 h-0.5 bg-muted" aria-hidden="true">
            <span
              className="block h-full bg-foreground motion-safe:transition-all motion-safe:duration-300"
              style={{ width: `${Math.round(Math.min(1, Math.max(0, order.progress)) * 100)}%` }}
            />
          </span>
        </div>
      ) : (
        <div className="flex min-h-11 items-center border-t border-border px-4 text-sm text-muted-foreground">
          <span className="flex items-center gap-2">
            <StatusIcon order={order} paused={paused} />
            {statusText}
          </span>
        </div>
      )}
    </div>
  )
}

export function withCrmDealCard(Original: React.ComponentType<DealCardProps>): React.ComponentType<DealCardProps> {
  function CrmDemoDealCardHost(props: DealCardProps) {
    const live = useOrderForDeal(props.deal.id)
    const enriched = readOrderSummary(props.deal.record?._crmDemo)
    const hasEnrichment = enriched !== null
    React.useEffect(() => {
      if (hasEnrichment && !getDemoState()) void refreshDemoState()
    }, [hasEnrichment])
    const order = live ?? enriched
    if (!order) return <Original {...props} />
    return <CrmDealCard {...props} order={order} />
  }
  CrmDemoDealCardHost.displayName = 'CrmDemoDealCardHost'
  return CrmDemoDealCardHost
}

export default CrmDealCard
