"use client"

import * as React from 'react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { useAppEvent } from '@open-mercato/ui/backend/injection/useAppEvent'
import { BIZDEV_AGENTS_FEATURES } from '../data/constants'
import { isRunActive, isRunFailed, readScoutSummary } from '../lib/agentActivity'
import { AgentActivityPanel } from './AgentActivityPanel'
import { fetchPipelineRuns, type PipelineRunItem } from './api'
import { useBizdevAccess } from './useBizdevAccess'

const ACTIVE_POLL_MS = 8000

export function StrategyAgentActivity({ strategyId }: { strategyId: string }) {
  const t = useT()
  const access = useBizdevAccess()
  const [run, setRun] = React.useState<PipelineRunItem | null>(null)
  const [reloadKey, setReloadKey] = React.useState(0)
  const previous = React.useRef<{ id: string; active: boolean } | null>(null)

  React.useEffect(() => {
    let cancelled = false
    fetchPipelineRuns({ strategyId })
      .then((runs) => {
        if (cancelled) return
        setRun(runs.find((entry) => entry.subjectKind === 'strategy' && entry.subjectId === strategyId && entry.lastProcess === 'scout') ?? null)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [strategyId, reloadKey])

  const active = !!run && isRunActive(run.status)

  React.useEffect(() => {
    if (!run) return
    const before = previous.current
    previous.current = { id: run.id, active }
    if (!before || before.id !== run.id || !before.active || active) return
    if (isRunFailed(run.status)) {
      flash(t('bizdev_agents.flash.scoutFailed', 'The company scout stopped — open the trace for details'), 'error')
      return
    }
    if (run.status !== 'done') return
    const added = readScoutSummary(run.details)?.added ?? 0
    flash(
      added > 0
        ? t('bizdev_agents.flash.scoutFinished', 'Scout added {count} companies — research is starting', { count: String(added) })
        : t('bizdev_agents.flash.scoutFinishedEmpty', 'Scout finished — no new companies this time'),
      'success',
    )
  }, [run, active, t])

  React.useEffect(() => {
    if (!active) return
    const timer = setInterval(() => setReloadKey((value) => value + 1), ACTIVE_POLL_MS)
    return () => clearInterval(timer)
  }, [active])

  useAppEvent('bizdev_agents.pipeline.updated', () => setReloadKey((value) => value + 1))

  if (!access.loaded || !access.can(BIZDEV_AGENTS_FEATURES.historyView) || !run) return null
  return (
    <AgentActivityPanel
      run={run}
      followWebSearch
      companiesHref={`/backend/prospects/companies?strategyId=${encodeURIComponent(strategyId)}`}
    />
  )
}
