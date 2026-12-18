"use client"

import * as React from 'react'
import Link from 'next/link'
import { ChevronRight, Flame, MailOpen, MessageSquareWarning, Reply } from 'lucide-react'
import { useT, type TranslateFn } from '@open-mercato/shared/lib/i18n/context'
import { Page, PageBody, PageHeader } from '@open-mercato/ui/backend/Page'
import { apiCall } from '@open-mercato/ui/backend/utils/apiCall'
import { LoadingMessage, ErrorMessage } from '@open-mercato/ui/backend/detail'
import { Button } from '@open-mercato/ui/primitives/button'
import type { OrderSummary } from '../../../lib/types'
import { PRIORITY_DRAFT_THRESHOLD } from '../../../lib/constants'
import { openDemoDialog } from '../../../components/demoStore'
import { formatMoney } from '../../../components/crmDemoFormat'

type PriorityReason = 'reply' | 'incomplete' | 'draft'

type PriorityItem = { reason: PriorityReason; order: OrderSummary }

type PriorityResponse = { items?: PriorityItem[]; threshold?: number; error?: string }

const REFRESH_THROTTLE_MS = 1500

function reasonText(t: TranslateFn, item: PriorityItem): string {
  const { order } = item
  if (item.reason === 'reply') {
    return t('crm_demo.priority.reason.reply', '{contact} replied to {quote}', { contact: order.contactName, quote: order.quoteNumber ?? '' })
  }
  if (item.reason === 'incomplete') {
    if (order.missing.includes('pitchDeg')) return t('crm_demo.priority.reason.pitch', 'Roof pitch is missing')
    if (order.missing.includes('areaM2')) return t('crm_demo.priority.reason.area', 'Roof dimensions are missing')
    return t('crm_demo.priority.reason.details', 'Request details are missing')
  }
  return t('crm_demo.priority.reason.draft', 'Draft {quote} is waiting for approval', { quote: order.quoteNumber ?? '' })
}

function PriorityRow({ item, t }: { item: PriorityItem; t: TranslateFn }) {
  const { order } = item
  const action = item.reason === 'reply'
    ? { label: t('crm_demo.priority.action.reply', 'Read reply'), run: () => openDemoDialog('reply', order.id) }
    : item.reason === 'incomplete'
      ? { label: t('crm_demo.priority.action.request', 'Open request'), run: () => openDemoDialog('request', order.id) }
      : { label: t('crm_demo.priority.action.draft', 'Review draft'), run: () => openDemoDialog('draft', order.id) }
  return (
    <li className="flex items-center gap-4 px-4 py-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-border bg-muted text-sm font-semibold text-muted-foreground" aria-hidden="true">
        {order.companyName.slice(0, 1).toUpperCase()}
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-semibold text-foreground">{order.companyName}</div>
        <div className="truncate text-sm text-muted-foreground">{reasonText(t, item)}</div>
      </div>
      <span className="shrink-0 text-sm font-semibold tabular-nums text-foreground">
        {order.quoteTotal !== null && item.reason !== 'incomplete' ? formatMoney(order.quoteTotal) : ''}
      </span>
      <Button type="button" variant="outline" size="sm" onClick={action.run}>
        {action.label}
        <ChevronRight className="size-4" aria-hidden="true" />
      </Button>
    </li>
  )
}

export default function CrmDemoPriorityPage() {
  const t = useT()
  const [items, setItems] = React.useState<PriorityItem[] | null>(null)
  const [threshold, setThreshold] = React.useState<number>(PRIORITY_DRAFT_THRESHOLD)
  const [error, setError] = React.useState<string | null>(null)
  const lastLoadRef = React.useRef(0)
  const pendingRef = React.useRef<number | null>(null)

  const load = React.useCallback(async () => {
    lastLoadRef.current = Date.now()
    const call = await apiCall<PriorityResponse>('/api/crm_demo/priority')
    if (!call.ok || !call.result) {
      setError(call.result?.error ?? t('crm_demo.priority.errors.load', 'Could not load the priority list.'))
      return
    }
    setError(null)
    setItems(Array.isArray(call.result.items) ? call.result.items : [])
    if (typeof call.result.threshold === 'number') setThreshold(call.result.threshold)
  }, [t])

  React.useEffect(() => {
    void load()
  }, [load])

  React.useEffect(() => {
    const handleState = () => {
      if (pendingRef.current !== null) return
      const wait = Math.max(0, REFRESH_THROTTLE_MS - (Date.now() - lastLoadRef.current))
      pendingRef.current = window.setTimeout(() => {
        pendingRef.current = null
        void load()
      }, wait)
    }
    window.addEventListener('crm-demo:state', handleState)
    return () => {
      window.removeEventListener('crm-demo:state', handleState)
      if (pendingRef.current !== null) window.clearTimeout(pendingRef.current)
      pendingRef.current = null
    }
  }, [load])

  const groups: Array<{ reason: PriorityReason; title: string; icon: React.ReactNode }> = [
    { reason: 'reply', title: t('crm_demo.priority.group.reply', 'Replied'), icon: <Reply className="size-4" aria-hidden="true" /> },
    { reason: 'incomplete', title: t('crm_demo.priority.group.incomplete', 'Missing details'), icon: <MessageSquareWarning className="size-4" aria-hidden="true" /> },
    {
      reason: 'draft',
      title: t('crm_demo.priority.group.draft', 'Drafts ≥ {amount}', { amount: formatMoney(threshold) }),
      icon: <MailOpen className="size-4" aria-hidden="true" />,
    },
  ]

  return (
    <Page>
      <PageBody>
        <div role="tablist" aria-label={t('crm_demo.priority.tabs', 'Deals views')} className="mb-4 flex items-end gap-1 border-b border-border">
          <Link
            href="/backend/customers/deals/pipeline"
            role="tab"
            aria-selected={false}
            className="inline-flex items-center border-b-2 border-transparent px-3.5 py-2.5 text-sm leading-normal text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:shadow-focus"
          >
            {t('crm_demo.priority.kanbanTab', 'Kanban')}
          </Link>
          <span
            role="tab"
            aria-selected={true}
            className="inline-flex items-center gap-1.5 border-b-2 border-foreground px-3.5 py-2.5 text-sm font-semibold leading-normal text-foreground"
          >
            <Flame className="size-3.5" aria-hidden="true" />
            {t('crm_demo.priority.tab', 'Top priority')}
          </span>
        </div>
        <PageHeader
          title={t('crm_demo.priority.title', 'Top priority')}
          description={t('crm_demo.priority.description', 'Replies, incomplete requests and large drafts that need a person.')}
        />
        <div className="mt-6 flex flex-col gap-6">
          {error ? <ErrorMessage label={error} /> : null}
          {!items && !error ? <LoadingMessage label={t('crm_demo.priority.loading', 'Loading priorities…')} /> : null}
          {items && items.length === 0 ? (
            <p className="rounded-xl border border-border bg-card px-4 py-6 text-center text-sm text-muted-foreground">
              {t('crm_demo.priority.empty', 'Nothing needs attention right now.')}
            </p>
          ) : null}
          {items && items.length > 0
            ? groups.map((group) => {
                const rows = items.filter((item) => item.reason === group.reason)
                if (!rows.length) return null
                return (
                  <section key={group.reason} className="flex flex-col gap-2">
                    <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                      {group.icon}
                      {group.title}
                      <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">{rows.length}</span>
                    </h2>
                    <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
                      {rows.map((item) => (
                        <PriorityRow key={item.order.id} item={item} t={t} />
                      ))}
                    </ul>
                  </section>
                )
              })
            : null}
        </div>
      </PageBody>
    </Page>
  )
}
