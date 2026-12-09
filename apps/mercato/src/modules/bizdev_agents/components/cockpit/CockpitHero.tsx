"use client"

import * as React from 'react'
import Link from 'next/link'
import { Globe2, Pencil, Radar, Target, UsersRound } from 'lucide-react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { Button } from '@open-mercato/ui/primitives/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@open-mercato/ui/primitives/select'
import { summarizeStrategy, type CockpitStrategy } from '../../lib/cockpitModel'
import { FindCompaniesButton } from '../FindCompaniesButton'
import { StrategyAgentActivity } from '../StrategyAgentActivity'
import { AgentPulse } from './AgentPulse'
import { useNow } from './useAnimatedNumber'

function IcpFact({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border bg-background px-3 py-1 text-xs text-foreground">
      {icon}
      <span className="truncate">{children}</span>
    </span>
  )
}

function LiveIndicator({ refreshedAt, activeRuns }: { refreshedAt: number | null; activeRuns: number }) {
  const t = useT()
  const now = useNow(true, 5000)
  const seconds = refreshedAt ? Math.max(0, Math.round((now - refreshedAt) / 1000)) : null
  return (
    <span className="inline-flex items-center gap-2 text-xs text-muted-foreground" data-testid="bizdev-cockpit-live">
      <AgentPulse />
      <span className="font-medium text-foreground">{t('bizdev_agents.cockpit.live', 'Live')}</span>
      {seconds !== null ? <span>{t('bizdev_agents.cockpit.updatedAgo', 'updated {seconds}s ago', { seconds: String(seconds) })}</span> : null}
      {activeRuns > 0 ? (
        <span className="rounded-full bg-status-info-bg px-2 py-0.5 font-medium text-status-info-text">
          {t('bizdev_agents.cockpit.agentsWorking', '{count} agents working', { count: String(activeRuns) })}
        </span>
      ) : null}
    </span>
  )
}

export type CockpitHeroProps = {
  strategies: CockpitStrategy[]
  strategy: CockpitStrategy
  onSelectStrategy: (strategyId: string) => void
  refreshedAt: number | null
  activeRuns: number
}

export function CockpitHero({ strategies, strategy, onSelectStrategy, refreshedAt, activeRuns }: CockpitHeroProps) {
  const t = useT()
  const summary = summarizeStrategy(strategy)
  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5 shadow-sm" data-testid="bizdev-cockpit-hero">
      <div className="flex flex-wrap items-start gap-4">
        <div className="min-w-0 flex-1 space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-lg bg-status-info-bg">
              <Radar className="size-5 text-status-info-icon" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {t('bizdev_agents.cockpit.activeStrategy', 'Active strategy')}
              </p>
              {strategies.length > 1 ? (
                <Select value={strategy.id} onValueChange={onSelectStrategy}>
                  <SelectTrigger size={36} className="min-w-64 text-base font-semibold" data-testid="bizdev-cockpit-strategy-select">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {strategies.map((entry) => (
                      <SelectItem key={entry.id} value={entry.id}>
                        {t('bizdev_agents.cockpit.strategyOption', '{name} · v{version}', { name: entry.name, version: String(entry.versionNumber) })}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <h1 className="truncate text-lg font-semibold text-foreground">
                  {t('bizdev_agents.cockpit.strategyOption', '{name} · v{version}', { name: strategy.name, version: String(strategy.versionNumber) })}
                </h1>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-2" data-testid="bizdev-cockpit-icp">
            {summary.segment ? <IcpFact icon={<Target className="size-3.5 text-muted-foreground" aria-hidden="true" />}>{summary.segment}</IcpFact> : null}
            {summary.countries ? <IcpFact icon={<Globe2 className="size-3.5 text-muted-foreground" aria-hidden="true" />}>{summary.countries}</IcpFact> : null}
            {summary.seats ? <IcpFact icon={<UsersRound className="size-3.5 text-muted-foreground" aria-hidden="true" />}>{summary.seats}</IcpFact> : null}
            <IcpFact icon={<span className="size-2 rounded-full bg-status-error-icon" aria-hidden="true" />}>
              {t('bizdev_agents.cockpit.thresholds', 'Hot ≥ {hot} · Warm ≥ {warm}', {
                hot: String(summary.thresholds.hot),
                warm: String(summary.thresholds.warm),
              })}
            </IcpFact>
          </div>
        </div>
        <div className="flex flex-col items-end gap-3">
          <LiveIndicator refreshedAt={refreshedAt} activeRuns={activeRuns} />
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button asChild variant="outline">
              <Link href={`/backend/bizdev/strategies/${encodeURIComponent(strategy.id)}`}>
                <Pencil aria-hidden="true" />
                {t('bizdev_agents.cockpit.editStrategy', 'Edit strategy')}
              </Link>
            </Button>
            <FindCompaniesButton strategyId={strategy.id} published />
          </div>
        </div>
      </div>
      <StrategyAgentActivity key={strategy.id} strategyId={strategy.id} />
    </section>
  )
}
