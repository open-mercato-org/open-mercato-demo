"use client"

import * as React from 'react'
import { KpiCard } from '@open-mercato/ui/backend/charts'

export type KpiTone = 'info' | 'success' | 'warning' | 'error' | 'neutral'

const TONE_CLASSES: Record<KpiTone, { box: string; icon: string }> = {
  info: { box: 'bg-status-info-bg', icon: 'text-status-info-icon' },
  success: { box: 'bg-status-success-bg', icon: 'text-status-success-icon' },
  warning: { box: 'bg-status-warning-bg', icon: 'text-status-warning-icon' },
  error: { box: 'bg-status-error-bg', icon: 'text-status-error-icon' },
  neutral: { box: 'bg-muted', icon: 'text-muted-foreground' },
}

export type DashboardKpi = {
  key: string
  title: string
  value: number | null
  icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>
  tone: KpiTone
  caption?: string
  formatValue?: (value: number) => string
}

type DashboardKpiGroupProps = {
  testId: string
  title: string
  description: string
  kpis: readonly DashboardKpi[]
  loading: boolean
}

export function DashboardKpiGroup({ testId, title, description, kpis, loading }: DashboardKpiGroupProps) {
  return (
    <section className="flex flex-col gap-3" data-testid={testId}>
      <header className="space-y-0.5">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h2>
        <p className="text-xs text-muted-foreground">{description}</p>
      </header>
      <div className="flex flex-1 flex-col gap-3">
        {kpis.map((kpi) => {
          const Icon = kpi.icon
          const tone = TONE_CLASSES[kpi.tone]
          return (
            <KpiCard
              key={kpi.key}
              className="flex-1"
              title={kpi.title}
              value={kpi.value}
              formatValue={kpi.formatValue}
              loading={loading}
              headerAction={(
                <span data-selena-chamfer="sm" className={`flex size-8 shrink-0 items-center justify-center rounded-md ${tone.box}`}>
                  <Icon className={`size-4 ${tone.icon}`} aria-hidden />
                </span>
              )}
              footer={kpi.caption ? <p className="text-xs text-muted-foreground">{kpi.caption}</p> : undefined}
            />
          )
        })}
      </div>
    </section>
  )
}
