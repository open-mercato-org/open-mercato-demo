"use client"

import * as React from 'react'
import { Bot, ShieldCheck, UserCheck, Wrench } from 'lucide-react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { gateRouteLabel, type AuditSummary } from './auditPresentation'

type SummaryTileProps = {
  icon: React.ReactNode
  label: string
  value: string
  hint?: string | null
  testId: string
}

function SummaryTile({ icon, label, value, hint, testId }: SummaryTileProps) {
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4" data-testid={testId}>
      <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <span className="flex size-6 items-center justify-center rounded-full bg-muted">{icon}</span>
        <span className="truncate">{label}</span>
      </div>
      <div className="truncate text-xl font-semibold leading-tight">{value}</div>
      {hint ? <div className="truncate text-xs text-muted-foreground">{hint}</div> : null}
    </div>
  )
}

export function AuditSummaryStrip({ summary }: { summary: AuditSummary }) {
  const t = useT()
  const route = summary.gateRoute ? gateRouteLabel(summary.gateRoute) : null
  const humanTotal = summary.humanDecided + summary.humanWaiting
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="selena-claim-audit-summary">
      <SummaryTile
        testId="selena-claim-audit-kpi-runs"
        icon={<Bot className="size-3.5" aria-hidden />}
        label={t('selena_demo.claimAudit.summary.agentRuns', 'Agent runs')}
        value={String(summary.agentRuns)}
        hint={summary.agentRuns > 0 ? t('selena_demo.claimAudit.summary.completedRuns', '{count} finished', { count: summary.completedRuns }) : null}
      />
      <SummaryTile
        testId="selena-claim-audit-kpi-tools"
        icon={<Wrench className="size-3.5" aria-hidden />}
        label={t('selena_demo.claimAudit.summary.toolCalls', 'Tool calls')}
        value={String(summary.toolCalls)}
        hint={t('selena_demo.claimAudit.summary.toolCallsHint', 'Data the agents looked up')}
      />
      <SummaryTile
        testId="selena-claim-audit-kpi-gate"
        icon={<ShieldCheck className="size-3.5" aria-hidden />}
        label={t('selena_demo.claimAudit.summary.gateRoute', 'Rule gate route')}
        value={route ? t(route.key, route.fallback) : t('selena_demo.claimAudit.summary.gateNotYet', 'Not reached yet')}
        hint={route ? t('selena_demo.claimAudit.summary.firedRules', '{count} rules fired', { count: summary.firedRules }) : null}
      />
      <SummaryTile
        testId="selena-claim-audit-kpi-humans"
        icon={<UserCheck className="size-3.5" aria-hidden />}
        label={t('selena_demo.claimAudit.summary.humanDecisions', 'Human decisions')}
        value={humanTotal > 0 ? `${summary.humanDecided} / ${humanTotal}` : '0'}
        hint={summary.humanWaiting > 0
          ? t('selena_demo.claimAudit.summary.humanWaiting', '{count} waiting for a person', { count: summary.humanWaiting })
          : humanTotal === 0 ? t('selena_demo.claimAudit.summary.noHumanNeeded', 'No person needed so far') : null}
      />
    </div>
  )
}
