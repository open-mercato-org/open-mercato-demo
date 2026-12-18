"use client"

import * as React from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { ArrowLeft, ArrowUpRight, Calculator, CheckCheck, ChevronDown, Download, FileText, Mail, MailOpen, MessageSquareReply, Paperclip, Sparkles } from 'lucide-react'
import { Page, PageBody, PageHeader } from '@open-mercato/ui/backend/Page'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { apiCall } from '@open-mercato/ui/backend/utils/apiCall'
import { LoadingMessage, ErrorMessage } from '@open-mercato/ui/backend/detail'
import { Button } from '@open-mercato/ui/primitives/button'
import { Badge, type BadgeVariant } from '@open-mercato/ui/primitives/badge'
import { Progress } from '@open-mercato/ui/primitives/progress'
import { cn } from '@open-mercato/shared/lib/utils'
import { openDemoDialog, refreshDemoState, useDemoState } from '../../../components/demoStore'
import { readPricingBreakdown } from '../../../lib/pricing/calculate'
import type { OrderDetail, OrderSummary } from '../../../lib/types'

type SalesQuoteRef = { id: string; quoteNumber: string | null; status: string | null }

type QuoteListItem = OrderSummary & {
  net: number
  currency: string
  quoteCreatedAt: string | null
  validUntil: string
  validityDays: number
  salesQuote: SalesQuoteRef | null
}

type QuotesResponse = { items: QuoteListItem[]; total: number }
type OrderResponse = { order: OrderDetail }

type QuoteStatus = 'writing' | 'draft' | 'sent' | 'replied'
type Translate = ReturnType<typeof useT>

const REFRESH_DEBOUNCE_MS = 500
const DAY_MS = 86400000
const PROCESSING_STEPS = new Set(['read', 'extract', 'verify', 'price', 'prepare', 'write', 'attach'])

const moneyFormatter = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' })
const numberFormatter = new Intl.NumberFormat('en-IE', { maximumFractionDigits: 2 })
const dateFormatter = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

function formatMoney(value: number, currency = 'EUR'): string {
  if (currency === 'EUR') return moneyFormatter.format(value)
  return new Intl.NumberFormat('en-IE', { style: 'currency', currency }).format(value)
}

function formatNumber(value: number): string {
  return numberFormatter.format(value)
}

function formatDate(value: string | null | undefined): string {
  if (!value) return '—'
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? '—' : dateFormatter.format(parsed)
}

function quoteStatusOf(order: Pick<OrderSummary, 'step' | 'replyReceivedAt'>): QuoteStatus {
  if (order.step === 'sent') return order.replyReceivedAt ? 'replied' : 'sent'
  if (order.step === 'draft') return 'draft'
  return 'writing'
}

const STATUS_VARIANT: Record<QuoteStatus, BadgeVariant> = {
  writing: 'info',
  draft: 'warning',
  sent: 'neutral',
  replied: 'success',
}

function statusLabel(status: QuoteStatus, t: Translate): string {
  if (status === 'writing') return t('crm_demo.quotes.status.writing', 'Writing reply')
  if (status === 'draft') return t('crm_demo.quotes.status.draft', 'Draft ready')
  if (status === 'sent') return t('crm_demo.quotes.status.sent', 'Sent')
  return t('crm_demo.quotes.status.replied', 'Customer replied')
}

function firstName(name: string): string {
  return name.split(' ')[0] ?? name
}

function pdfHref(orderId: string, download = false): string {
  return `/api/crm_demo/orders/${encodeURIComponent(orderId)}/pdf${download ? '?download=1' : ''}`
}

function QuoteRow({ item, selected, onSelect, t }: { item: QuoteListItem; selected: boolean; onSelect: (id: string) => void; t: Translate }) {
  const status = quoteStatusOf(item)
  return (
    <button
      type="button"
      onClick={() => onSelect(item.id)}
      aria-current={selected ? 'true' : undefined}
      className={cn(
        'block w-full rounded-md border px-4 py-3 text-left transition-colors',
        selected ? 'border-border bg-background shadow-sm' : 'border-transparent hover:bg-muted',
      )}
    >
      <div className="flex items-center justify-between gap-2 text-xs tabular-nums text-muted-foreground">
        <span className="font-medium text-foreground">{item.quoteNumber}</span>
        <span>{formatMoney(item.net, item.currency)}</span>
      </div>
      <div className="mt-1 truncate text-sm font-semibold">{item.companyName}</div>
      <div className="mt-2">
        <Badge variant={STATUS_VARIANT[status]} dot>
          {statusLabel(status, t)}
        </Badge>
      </div>
    </button>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="mt-1 text-sm">{children}</div>
    </div>
  )
}

function LinesTable({ order, t }: { order: OrderDetail; t: Translate }) {
  const calculation = order.calculation
  if (!calculation) return null
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm tabular-nums">
        <thead>
          <tr className="border-b text-xs text-muted-foreground">
            <th className="py-2 pr-3 text-left font-medium">{t('crm_demo.quotes.lines.item', 'Item')}</th>
            <th className="px-3 py-2 text-right font-medium">{t('crm_demo.quotes.lines.quantity', 'Quantity')}</th>
            <th className="px-3 py-2 text-right font-medium">{t('crm_demo.quotes.lines.unitPrice', 'Unit price')}</th>
            <th className="py-2 pl-3 text-right font-medium">{t('crm_demo.quotes.lines.amount', 'Amount')}</th>
          </tr>
        </thead>
        <tbody>
          {calculation.lines.map((line, index) => (
            <tr key={`${line.label}-${index}`} className="border-b">
              <td className="py-2.5 pr-3">{line.label}</td>
              <td className="whitespace-nowrap px-3 py-2.5 text-right">
                {formatNumber(line.qty)} <span className="text-muted-foreground">{line.unit}</span>
              </td>
              <td className="whitespace-nowrap px-3 py-2.5 text-right">{formatMoney(line.unitPrice, calculation.currency)}</td>
              <td className="whitespace-nowrap py-2.5 pl-3 text-right font-medium">{formatMoney(line.amount, calculation.currency)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th colSpan={3} className="pt-4 pr-3 text-left text-base font-semibold">
              {t('crm_demo.quotes.netTotal', 'Net total')}
              <span className="ml-2 text-xs font-normal text-muted-foreground">{t('crm_demo.quotes.excludesVat', 'Prices exclude VAT')}</span>
            </th>
            <td className="whitespace-nowrap pt-4 pl-3 text-right text-lg font-semibold">{formatMoney(calculation.net, calculation.currency)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

function CalculationSection({ order, t }: { order: OrderDetail; t: Translate }) {
  const calculation = order.calculation
  if (!calculation) return null
  const extracted = order.extracted
  const breakdown = readPricingBreakdown(calculation)
  const area = extracted?.areaM2 ?? null
  const factor = 1 + calculation.allowancePct / 100
  const surface = area !== null ? Math.round(area * factor * 100) / 100 : null
  const panelLine = calculation.lines[0] ?? null
  const rows: Array<{ label: string; value: string }> = []
  if (area !== null) {
    rows.push({
      label: t('crm_demo.quotes.calc.roof', 'Roof surface'),
      value:
        extracted?.pitchDeg != null
          ? t('crm_demo.quotes.calc.roofValue', '{area} m² at {pitch}° pitch', { area: formatNumber(area), pitch: formatNumber(extracted.pitchDeg) })
          : `${formatNumber(area)} m²`,
    })
    rows.push({
      label: t('crm_demo.quotes.calc.allowance', 'Allowance for cuts'),
      value: `+${formatNumber(calculation.allowancePct)}% · ${formatNumber(area)} m² × ${factor.toFixed(2)} = ${formatNumber(surface ?? 0)} m²`,
    })
  }
  if (surface === null || Math.abs(surface - calculation.quantityM2) > 0.001) {
    rows.push({
      label: t('crm_demo.quotes.calc.quantity', 'Quoted quantity'),
      value: t('crm_demo.quotes.calc.quantityValue', '{quantity} m² after whole-panel and order rounding', { quantity: formatNumber(calculation.quantityM2) }),
    })
  }
  if (panelLine) {
    rows.push({
      label: breakdown?.panelName ?? panelLine.label,
      value: `${formatNumber(panelLine.qty)} ${panelLine.unit} × ${formatMoney(panelLine.unitPrice, calculation.currency)} = ${formatMoney(panelLine.amount, calculation.currency)}`,
    })
  }
  if (breakdown) {
    rows.push({
      label: t('crm_demo.quotes.calc.materials', 'Materials'),
      value: t('crm_demo.quotes.calc.materialsValue', '{panels} panels · {packs} packs · {trips} delivery trip(s)', {
        panels: breakdown.materials.panelCount,
        packs: breakdown.materials.packs,
        trips: breakdown.materials.trips,
      }),
    })
  }
  const basis =
    breakdown?.priceBasis === 'factory'
      ? t('crm_demo.quotes.calc.basisFactory', 'The unit rate is built from factory costs plus the target margin ({margin}%).', { margin: formatNumber(breakdown.costing.marginPct) })
      : breakdown?.priceBasis === 'volume'
        ? t('crm_demo.quotes.calc.basisVolume', 'The order qualifies for the volume rate.')
        : t('crm_demo.quotes.calc.basisStandard', 'The order is priced at the standard rate.')
  const rulesVersion = order.rulesVersion ?? calculation.rulesVersion
  return (
    <section className="rounded-lg bg-muted p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Calculator className="size-4" aria-hidden />
          {t('crm_demo.quotes.calc.title', 'Calculation')}
        </div>
        <span className="text-xs text-muted-foreground">{t('crm_demo.quotes.calc.rules', 'Pricing rules v{version}', { version: rulesVersion })}</span>
      </div>
      <dl className="mt-3 grid gap-2 text-sm tabular-nums">
        {rows.map((row) => (
          <div key={row.label} className="grid gap-1 sm:grid-cols-3 sm:gap-3">
            <dt className="text-muted-foreground">{row.label}</dt>
            <dd className="sm:col-span-2">{row.value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs text-muted-foreground">{basis}</p>
    </section>
  )
}

function OriginalRequest({ order, t }: { order: OrderDetail; t: Translate }) {
  const [open, setOpen] = React.useState(false)
  const regionId = `crm-demo-request-${order.id}`
  return (
    <section className="rounded-lg border">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls={regionId}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm font-medium"
      >
        <span className="flex items-center gap-2">
          <Mail className="size-4" aria-hidden />
          {t('crm_demo.quotes.request.title', 'Original request')}
        </span>
        <ChevronDown className={cn('size-4 text-muted-foreground transition-transform', open && 'rotate-180')} aria-hidden />
      </button>
      {open ? (
        <div id={regionId} className="border-t px-4 py-3">
          <div className="text-xs text-muted-foreground">
            {t('crm_demo.quotes.request.from', 'From {name} <{email}>', { name: order.contactName, email: order.contactEmail })}
          </div>
          <div className="mt-1 text-sm font-semibold">{order.subject}</div>
          <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed">{order.inboundBody}</p>
        </div>
      ) : null}
    </section>
  )
}

function QuoteDocument({ order, item, t }: { order: OrderDetail; item: QuoteListItem | null; t: Translate }) {
  const validityDays = item?.validityDays ?? order.calculation?.validityDays ?? 30
  const createdAt = order.quoteCreatedAt ?? order.createdAt
  const validUntil = item?.validUntil ?? new Date(new Date(createdAt).getTime() + validityDays * DAY_MS).toISOString()
  const salesQuoteId = item?.salesQuote?.id ?? order.quoteId
  const sent = order.step === 'sent'
  return (
    <section className="rounded-xl border bg-background p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <h2 className="text-2xl font-semibold tracking-tight">{order.quoteNumber}</h2>
          <Badge variant="muted">{sent ? t('crm_demo.quotes.tag.sent', 'Sent') : t('crm_demo.quotes.tag.created', 'Created')}</Badge>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {salesQuoteId ? (
            <Button asChild variant="outline" size="sm">
              <Link href={`/backend/sales/quotes/${encodeURIComponent(salesQuoteId)}`}>
                {t('crm_demo.quotes.actions.openInSales', 'Open in Sales')}
                <ArrowUpRight className="size-4" aria-hidden />
              </Link>
            </Button>
          ) : null}
          <Button asChild size="sm">
            <a href={pdfHref(order.id, true)} download={`${order.quoteNumber ?? 'quote'}.pdf`}>
              <Download className="size-4" aria-hidden />
              {t('crm_demo.quotes.actions.downloadPdf', 'Download PDF')}
            </a>
          </Button>
        </div>
      </div>

      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label={t('crm_demo.quotes.preparedFor', 'Prepared for')}>
          <div className="font-semibold">{order.companyName}</div>
          <div className="truncate text-muted-foreground">{order.contactName}</div>
          <div className="truncate text-xs text-muted-foreground">{order.contactEmail}</div>
        </Field>
        <Field label={t('crm_demo.quotes.project', 'Project')}>
          <div className="font-semibold">{order.project}</div>
          <div className="text-muted-foreground">{order.extracted?.city ?? order.city}</div>
        </Field>
        <Field label={t('crm_demo.quotes.created', 'Created')}>
          <span className="tabular-nums">{formatDate(createdAt)}</span>
        </Field>
        <Field label={t('crm_demo.quotes.validUntil', 'Valid until')}>
          <span className="tabular-nums">{formatDate(validUntil)}</span>
          <div className="text-xs text-muted-foreground">{t('crm_demo.quotes.validFor', 'Valid for {days} days', { days: validityDays })}</div>
        </Field>
      </div>

      <div className="mt-6">
        <LinesTable order={order} t={t} />
      </div>

      <div className="mt-6 grid gap-3">
        <CalculationSection order={order} t={t} />
        <OriginalRequest key={order.id} order={order} t={t} />
      </div>
    </section>
  )
}

function ReplyStatus({ order, live, t }: { order: OrderDetail; live: OrderSummary | null; t: Translate }) {
  const current = live ?? order
  const status = quoteStatusOf(current)
  const name = firstName(order.contactName)
  let icon = <Sparkles className="size-5" aria-hidden />
  let title = statusLabel(status, t)
  let hint = ''
  let action: React.ReactNode = null
  if (status === 'writing') {
    const attaching = current.step === 'attach'
    icon = attaching ? <Paperclip className="size-5" aria-hidden /> : <Sparkles className="size-5" aria-hidden />
    title = attaching ? t('crm_demo.quotes.reply.attaching', 'Attaching PDF…') : t('crm_demo.quotes.reply.writing', 'Writing reply…')
    hint = attaching
      ? t('crm_demo.quotes.reply.attachingHint', 'Adding {file} to the reply for {name}.', { file: `${order.quoteNumber}.pdf`, name })
      : t('crm_demo.quotes.reply.writingHint', 'The AI writer is explaining the {allowance}% allowance for cuts to {name}.', {
          allowance: formatNumber(order.calculation?.allowancePct ?? 0),
          name,
        })
  } else if (status === 'draft') {
    icon = <MailOpen className="size-5" aria-hidden />
    hint = t('crm_demo.quotes.reply.draftHint', 'Review the reply and attached quote before sending.')
    action = (
      <Button size="sm" onClick={() => openDemoDialog('draft', order.id)}>
        {t('crm_demo.quotes.reply.reviewDraft', 'Review draft')}
      </Button>
    )
  } else if (status === 'replied') {
    icon = <MessageSquareReply className="size-5" aria-hidden />
    hint = t('crm_demo.quotes.reply.repliedHint', '{name} answered the quote.', { name: order.contactName })
    action = (
      <Button size="sm" onClick={() => openDemoDialog('reply', order.id)}>
        {t('crm_demo.quotes.reply.openReply', 'Open reply')}
      </Button>
    )
  } else {
    icon = <CheckCheck className="size-5" aria-hidden />
    title = t('crm_demo.quotes.reply.sent', 'Quote sent')
    hint = t('crm_demo.quotes.reply.sentHint', 'Approved and sent to {email}.', { email: order.contactEmail })
    action = (
      <Button size="sm" variant="outline" onClick={() => openDemoDialog('sent', order.id)}>
        {t('crm_demo.quotes.reply.viewSent', 'View sent email')}
      </Button>
    )
  }
  return (
    <section className="rounded-xl border bg-background px-5 py-4" aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {icon}
          <div>
            <div className="text-sm font-semibold">{title}</div>
            <div className="text-xs text-muted-foreground">{hint}</div>
          </div>
        </div>
        {action}
      </div>
      {status === 'writing' ? <Progress className="mt-3" value={Math.round((current.progress ?? 0) * 100)} /> : null}
    </section>
  )
}

export default function CrmDemoQuotesPage() {
  const t = useT()
  const searchParams = useSearchParams()
  const requestedOrderId = searchParams?.get('order') ?? null
  const demoState = useDemoState()
  const [items, setItems] = React.useState<QuoteListItem[] | null>(null)
  const [listError, setListError] = React.useState<string | null>(null)
  const [selectedId, setSelectedId] = React.useState<string | null>(requestedOrderId)
  const [detail, setDetail] = React.useState<OrderDetail | null>(null)
  const [detailError, setDetailError] = React.useState<string | null>(null)
  const listRequestRef = React.useRef(0)
  const detailRequestRef = React.useRef(0)
  const detailRef = React.useRef<OrderDetail | null>(null)
  detailRef.current = detail

  const loadDetail = React.useCallback(
    async (orderId: string) => {
      const requestId = ++detailRequestRef.current
      const call = await apiCall<OrderResponse>(`/api/crm_demo/orders/${encodeURIComponent(orderId)}`)
      if (requestId !== detailRequestRef.current) return
      if (!call.ok || !call.result?.order) {
        setDetailError(t('crm_demo.quotes.detailError', 'Could not load this quote.'))
        return
      }
      setDetailError(null)
      setDetail(call.result.order)
    },
    [t],
  )

  const loadList = React.useCallback(async () => {
    const requestId = ++listRequestRef.current
    const call = await apiCall<QuotesResponse>('/api/crm_demo/quotes')
    if (requestId !== listRequestRef.current) return
    if (!call.ok || !call.result) {
      setListError(t('crm_demo.quotes.loadError', 'Could not load quotes.'))
      return
    }
    setListError(null)
    setItems(call.result.items)
  }, [t])

  React.useEffect(() => {
    void loadList()
    void refreshDemoState()
    let timer: ReturnType<typeof setTimeout> | null = null
    const onState = () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        timer = null
        void loadList()
      }, REFRESH_DEBOUNCE_MS)
    }
    window.addEventListener('crm-demo:state', onState)
    return () => {
      window.removeEventListener('crm-demo:state', onState)
      if (timer) clearTimeout(timer)
    }
  }, [loadList])

  React.useEffect(() => {
    if (requestedOrderId) setSelectedId(requestedOrderId)
  }, [requestedOrderId])

  React.useEffect(() => {
    if (!items) return
    if (selectedId && items.some((item) => item.id === selectedId)) return
    if (selectedId && selectedId === requestedOrderId) return
    setSelectedId(items[0]?.id ?? null)
  }, [items, selectedId, requestedOrderId])

  React.useEffect(() => {
    if (!selectedId) {
      setDetail(null)
      return
    }
    if (detailRef.current?.id !== selectedId) setDetail(null)
    setDetailError(null)
    void loadDetail(selectedId)
  }, [selectedId, loadDetail])

  const selectedItem = React.useMemo(() => items?.find((item) => item.id === selectedId) ?? null, [items, selectedId])

  React.useEffect(() => {
    const current = detailRef.current
    if (!selectedItem || !current || current.id !== selectedItem.id) return
    const stale = current.updatedAt !== selectedItem.updatedAt || current.step !== selectedItem.step
    if (stale || PROCESSING_STEPS.has(current.step)) void loadDetail(selectedItem.id)
  }, [selectedItem, loadDetail])

  const liveSummary = React.useMemo(
    () => demoState?.orders.find((order) => order.id === selectedId) ?? selectedItem ?? null,
    [demoState, selectedId, selectedItem],
  )

  const headerActions = (
    <Button asChild variant="outline">
      <Link href="/backend/crm-demo/deals">
        <ArrowLeft className="size-4" aria-hidden />
        {t('crm_demo.quotes.actions.backToDeals', 'Back to Deals')}
      </Link>
    </Button>
  )

  if (!items && !listError) {
    return (
      <Page>
        <PageBody>
          <LoadingMessage label={t('crm_demo.quotes.loading', 'Loading quotes…')} />
        </PageBody>
      </Page>
    )
  }

  if (!items) {
    return (
      <Page>
        <PageBody>
          <ErrorMessage
            label={listError ?? t('crm_demo.quotes.loadError', 'Could not load quotes.')}
            action={
              <Button variant="outline" onClick={() => void loadList()}>
                {t('crm_demo.quotes.retry', 'Try again')}
              </Button>
            }
          />
        </PageBody>
      </Page>
    )
  }

  return (
    <Page>
      <PageHeader
        title={t('crm_demo.quotes.title', 'Quotes')}
        description={t('crm_demo.quotes.count', '{count} quotes', { count: items.length })}
        actions={headerActions}
      />
      <PageBody>
        {items.length === 0 ? (
          <div className="rounded-xl border bg-background p-8 text-center">
            <FileText className="mx-auto size-6 text-muted-foreground" aria-hidden />
            <div className="mt-3 text-sm font-semibold">{t('crm_demo.quotes.empty.title', 'No quotes yet')}</div>
            <p className="mt-1 text-sm text-muted-foreground">
              {t('crm_demo.quotes.empty.body', 'Quotes appear here as soon as the estimator prices a request.')}
            </p>
          </div>
        ) : (
          <div className="grid items-start gap-6 lg:grid-cols-12">
            <nav className="rounded-xl border bg-muted p-2 lg:col-span-4 xl:col-span-3" aria-label={t('crm_demo.quotes.all', 'All quotes')}>
              <div className="px-3 pb-2 pt-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {t('crm_demo.quotes.all', 'All quotes')}
              </div>
              <div className="grid gap-1">
                {items.map((item) => (
                  <QuoteRow key={item.id} item={item} selected={item.id === selectedId} onSelect={setSelectedId} t={t} />
                ))}
              </div>
            </nav>
            <div className="grid min-w-0 gap-4 lg:col-span-8 xl:col-span-9">
              {detailError && !detail ? (
                <ErrorMessage
                  label={detailError}
                  action={
                    selectedId ? (
                      <Button variant="outline" onClick={() => void loadDetail(selectedId)}>
                        {t('crm_demo.quotes.retry', 'Try again')}
                      </Button>
                    ) : null
                  }
                />
              ) : !detail || detail.id !== selectedId ? (
                <LoadingMessage label={t('crm_demo.quotes.loadingDetail', 'Loading quote…')} />
              ) : !detail.calculation ? (
                <div className="rounded-xl border bg-background p-6 text-sm text-muted-foreground">
                  {t('crm_demo.quotes.notPriced', 'This request has no quote yet.')}
                </div>
              ) : (
                <>
                  <QuoteDocument order={detail} item={selectedItem} t={t} />
                  <ReplyStatus order={detail} live={liveSummary} t={t} />
                </>
              )}
            </div>
          </div>
        )}
      </PageBody>
    </Page>
  )
}
