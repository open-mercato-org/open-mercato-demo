"use client"

import * as React from 'react'
import { VisuallyHidden } from '@radix-ui/react-visually-hidden'
import { ChartColumnIncreasing, Clock3, Medal, Trophy } from 'lucide-react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { Button } from '@open-mercato/ui/primitives/button'
import { Dialog, DialogContent, DialogTitle } from '@open-mercato/ui/primitives/dialog'

type DealStatsPayload = {
  dealValue: number | null
  dealCurrency: string | null
  closureOutcome: 'won' | 'lost'
  closedAt: string
  pipelineName: string | null
  dealsClosedThisPeriod: number
  salesCycleDays: number | null
  dealRankInQuarter: number | null
  lossReason: string | null
}

type DealWonPopupProps = {
  open: boolean
  onClose: () => void
  dealTitle: string
  stats: DealStatsPayload | null
  onViewDashboard?: () => void
  onBackToPipeline?: () => void
}

function formatCurrency(value: number | null, currency: string | null): string {
  if (value === null || !Number.isFinite(value)) return '—'
  if (!currency) return value.toLocaleString()
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(value)
  } catch {
    return `${value.toLocaleString()} ${currency}`
  }
}

function formatClosedDate(value: string, t: ReturnType<typeof useT>): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return t('customers.deals.detail.won.closed', 'Closed')
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

function formatSalesCycle(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—'
  if (value >= 30) {
    const months = Math.max(1, Math.round(value / 30))
    return `${months} mo`
  }
  return `${value}d`
}

function StatCard({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode
  label: string
  value: string
}) {
  return (
    <div className="flex flex-col items-center gap-1 px-2 py-3">
      <span className="text-muted-foreground" aria-hidden="true">{icon}</span>
      <span className="text-xl font-semibold tabular-nums text-foreground">{value}</span>
      <span className="text-xs leading-tight text-muted-foreground">{label}</span>
    </div>
  )
}

export function DealWonPopup({
  open,
  onClose,
  dealTitle,
  stats,
  onViewDashboard,
  onBackToPipeline,
}: DealWonPopupProps) {
  const t = useT()

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => { if (!nextOpen) onClose() }}>
      <DialogContent className="max-h-[90vh] overflow-hidden p-0 sm:max-w-md">
        <VisuallyHidden>
          <DialogTitle>{t('customers.deals.detail.won.title', 'Closed successfully')}</DialogTitle>
        </VisuallyHidden>
        <div className="max-h-[90vh] overflow-y-auto rounded-2xl bg-card">
          <div className="flex flex-col items-center gap-3 border-b bg-status-success-bg px-6 pb-6 pt-8 text-center">
            <span className="flex size-16 items-center justify-center rounded-full bg-background text-status-success-icon shadow-sm ring-4 ring-status-success-border">
              <Trophy className="size-8" strokeWidth={1.75} aria-hidden="true" />
            </span>
            <div className="space-y-1">
              <h2 className="text-xl font-semibold leading-tight text-foreground">
                {t('customers.deals.detail.won.title', 'Closed successfully')}
              </h2>
              <p className="text-sm text-muted-foreground">
                {t('customers.deals.detail.won.subtitle', 'You are a sales machine!')}
              </p>
            </div>
          </div>

          <div className="space-y-4 px-6 pb-6 pt-5">
            <div className="space-y-1 text-center">
              <p className="line-clamp-2 text-sm font-medium text-foreground">{dealTitle}</p>
              {stats && stats.dealValue !== null && Number.isFinite(stats.dealValue) ? (
                <p className="text-2xl font-semibold tabular-nums text-foreground">
                  {formatCurrency(stats.dealValue, stats.dealCurrency)}
                </p>
              ) : null}
              <p className="text-xs text-muted-foreground">
                {t('customers.deals.detail.won.closed', 'Won')} · {stats ? formatClosedDate(stats.closedAt, t) : '—'}
                {' · '}
                {stats?.pipelineName ?? t('customers.deals.detail.won.pipelineFallback', 'Current pipeline')}
              </p>
            </div>

            <div className="grid grid-cols-3 divide-x rounded-xl border bg-muted/20">
              <StatCard
                icon={<ChartColumnIncreasing className="size-4" />}
                label={t('customers.deals.detail.won.dealsThisWeek', 'Deals this week')}
                value={stats ? String(stats.dealsClosedThisPeriod) : '—'}
              />
              <StatCard
                icon={<Clock3 className="size-4" />}
                label={t('customers.deals.detail.won.salesCycle', 'Sales cycle')}
                value={formatSalesCycle(stats?.salesCycleDays ?? null)}
              />
              <StatCard
                icon={<Medal className="size-4" />}
                label={t('customers.deals.detail.won.rank', 'Quarter rank')}
                value={stats?.dealRankInQuarter !== null && stats?.dealRankInQuarter !== undefined ? `#${stats.dealRankInQuarter}` : '—'}
              />
            </div>

            <div className="flex flex-col gap-2 pt-1">
              {onViewDashboard ? (
                <Button type="button" className="w-full" onClick={onViewDashboard}>
                  {t('customers.deals.detail.won.primaryAction', 'View sales report')}
                </Button>
              ) : null}
              <Button type="button" variant={onViewDashboard ? 'outline' : 'default'} className="w-full" onClick={onBackToPipeline ?? onClose}>
                {t('customers.deals.detail.won.secondaryAction', 'Back to pipeline')}
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
