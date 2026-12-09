"use client"

import * as React from 'react'
import Link from 'next/link'
import { Radar } from 'lucide-react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { Button } from '@open-mercato/ui/primitives/button'
import { EmptyState } from '@open-mercato/ui/primitives/empty-state'
import { Skeleton } from '@open-mercato/ui/primitives/skeleton'
import { ErrorMessage } from '@open-mercato/ui/backend/detail'
import { buildFunnelCards, computeKpis, isActiveRunStatus } from '../../lib/cockpitModel'
import { ApprovalsRail } from './ApprovalsRail'
import { CockpitHero } from './CockpitHero'
import { FunnelBoard } from './FunnelBoard'
import { KpiStrip } from './KpiStrip'
import { LiveAgentFeed } from './LiveAgentFeed'
import { useCockpitData } from './useCockpitData'

const SKELETON_COLUMNS = ['found', 'researching', 'scored', 'draft_ready', 'in_outreach', 'converted']

function CockpitSkeleton() {
  return (
    <div className="space-y-4" data-testid="bizdev-cockpit-loading">
      <Skeleton className="h-32 w-full rounded-xl" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {SKELETON_COLUMNS.map((key) => (
          <Skeleton key={key} className="h-28 rounded-lg" />
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
        {SKELETON_COLUMNS.map((key) => (
          <Skeleton key={key} className="h-96 rounded-xl" />
        ))}
      </div>
    </div>
  )
}

export function BizdevCockpit() {
  const t = useT()
  const [selectedStrategyId, setSelectedStrategyId] = React.useState<string | null>(null)
  const { data, loading, failed, refreshedAt, scheduleReload, dropDraft } = useCockpitData(selectedStrategyId)

  const cards = React.useMemo(() => (data ? buildFunnelCards(data) : []), [data])
  const kpis = React.useMemo(() => (data ? computeKpis(data, cards) : null), [data, cards])
  const activeRuns = data?.runs.filter((run) => isActiveRunStatus(run.status)).length ?? 0
  const strategy = data?.strategies.find((entry) => entry.id === data.strategyId) ?? null

  if (!data) {
    if (loading) return <CockpitSkeleton />
    if (failed) return <ErrorMessage label={t('bizdev_agents.cockpit.loadFailed', 'Could not load the cockpit')} />
  }

  if (!data || !strategy || !kpis) {
    return (
      <EmptyState
        size="lg"
        icon={<Radar className="size-6" aria-hidden="true" />}
        title={t('bizdev_agents.cockpit.noStrategyTitle', 'Publish a strategy to light up the cockpit')}
        description={t(
          'bizdev_agents.cockpit.noStrategyDescription',
          'The cockpit follows a published strategy: who you target, where and which roles. Publish one and the agents start finding companies.',
        )}
        actions={
          <Button asChild>
            <Link href="/backend/bizdev/strategies">{t('bizdev_agents.cockpit.openStrategies', 'Open strategies')}</Link>
          </Button>
        }
      />
    )
  }

  return (
    <div className={`space-y-4 transition-opacity duration-300 ${loading ? 'opacity-70' : ''}`} data-testid="bizdev-cockpit">
      <CockpitHero
        strategies={data.strategies}
        strategy={strategy}
        onSelectStrategy={setSelectedStrategyId}
        refreshedAt={refreshedAt}
        activeRuns={activeRuns}
      />
      {failed ? <ErrorMessage label={t('bizdev_agents.cockpit.refreshFailed', 'Live refresh failed — showing the last known state')} /> : null}
      <KpiStrip kpis={kpis} />
      <div className="grid gap-4 2xl:grid-cols-4">
        <div className="min-w-0 2xl:col-span-3">
          <h2 className="sr-only">{t('bizdev_agents.cockpit.funnel.title', 'Pipeline funnel')}</h2>
          <FunnelBoard cards={cards} strategyId={strategy.id} />
        </div>
        <div className="grid min-w-0 gap-4 md:grid-cols-2 2xl:grid-cols-1 2xl:content-start">
          <ApprovalsRail drafts={data.drafts} onChanged={scheduleReload} onDropped={dropDraft} />
          <LiveAgentFeed runs={data.runs} />
        </div>
      </div>
      <span className="sr-only" aria-live="polite">
        {t('bizdev_agents.cockpit.srSummary', '{companies} companies, {drafts} drafts awaiting approval', {
          companies: String(kpis.companies),
          drafts: String(kpis.awaitingApproval),
        })}
      </span>
    </div>
  )
}

export default BizdevCockpit
