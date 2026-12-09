"use client"

import * as React from 'react'
import Link from 'next/link'
import { Bot, Microscope, PenLine, Radar } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { StatusBadge, type StatusBadgeVariant } from '@open-mercato/ui/primitives/status-badge'
import { EmptyState } from '@open-mercato/ui/primitives/empty-state'
import { Spinner } from '@open-mercato/ui/primitives/spinner'
import { formatElapsed } from '../../lib/agentActivity'
import { isActiveRunStatus, type CockpitRun } from '../../lib/cockpitModel'
import { AgentPulse } from './AgentPulse'
import { useNow } from './useAnimatedNumber'

const VISIBLE_RUNS = 15

const PROCESS_ICONS: Record<string, LucideIcon> = { scout: Radar, research: Microscope, draft: PenLine }

const PROCESS_LABELS: Record<string, { key: string; fallback: string }> = {
  scout: { key: 'bizdev_agents.cockpit.feed.process.scout', fallback: 'Company scout' },
  research: { key: 'bizdev_agents.cockpit.feed.process.research', fallback: 'Researcher' },
  draft: { key: 'bizdev_agents.cockpit.feed.process.draft', fallback: 'Drafter' },
}

const STATUS_VARIANTS: Record<string, StatusBadgeVariant> = {
  queued: 'info',
  running: 'info',
  done: 'success',
  failed: 'error',
  draft_failed: 'error',
  no_hook: 'warning',
  skipped: 'neutral',
}

const STATUS_FALLBACKS: Record<string, string> = {
  queued: 'Queued',
  running: 'Running',
  done: 'Done',
  failed: 'Failed',
  draft_failed: 'Draft failed',
  no_hook: 'No hook',
  skipped: 'Skipped',
}

function elapsedOf(run: CockpitRun, now: number): string | null {
  const start = run.startedAt ? Date.parse(run.startedAt) : Number.NaN
  if (!Number.isFinite(start)) return null
  const end = !isActiveRunStatus(run.status) && run.finishedAt ? Date.parse(run.finishedAt) : now
  return formatElapsed(Math.max(0, (Number.isFinite(end) ? end : now) - start))
}

function RunRow({ run, now }: { run: CockpitRun; now: number }) {
  const t = useT()
  const active = isActiveRunStatus(run.status)
  const Icon = PROCESS_ICONS[run.lastProcess] ?? Bot
  const process = PROCESS_LABELS[run.lastProcess]
  const elapsed = elapsedOf(run, now)
  return (
    <li
      className={`flex items-start gap-3 rounded-lg px-2 py-2 animate-in fade-in slide-in-from-top-1 duration-500 ${active ? 'bg-status-info-bg' : 'hover:bg-muted'}`}
      data-testid="bizdev-cockpit-run"
      data-status={run.status}
    >
      <span className="relative mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-background shadow-xs">
        <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
        {active ? <AgentPulse className="absolute -right-0.5 -top-0.5" /> : null}
      </span>
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="truncate text-sm text-foreground">
          <span className="font-medium">{process ? t(process.key, process.fallback) : run.lastProcess}</span>
          {' · '}
          {run.subjectName ?? t('bizdev_agents.cockpit.feed.unknownSubject', 'Unknown subject')}
        </p>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <StatusBadge variant={STATUS_VARIANTS[run.status] ?? 'neutral'} dot>
            {t(`bizdev_agents.cockpit.feed.status.${run.status}`, STATUS_FALLBACKS[run.status] ?? run.status)}
          </StatusBadge>
          {elapsed ? <span>{elapsed}</span> : null}
          {active ? <Spinner size="sm" /> : null}
          {run.agentRunId ? (
            <Link className="underline underline-offset-2 hover:text-foreground" href={`/backend/traces/${encodeURIComponent(run.agentRunId)}`}>
              {t('bizdev_agents.cockpit.feed.trace', 'Trace')}
            </Link>
          ) : null}
        </div>
        {run.errorMessage && !active ? <p className="line-clamp-2 text-xs text-status-error-text">{run.errorMessage}</p> : null}
      </div>
    </li>
  )
}

export function LiveAgentFeed({ runs }: { runs: CockpitRun[] }) {
  const t = useT()
  const activeCount = runs.filter((run) => isActiveRunStatus(run.status)).length
  const now = useNow(activeCount > 0)
  const visible = runs.slice(0, VISIBLE_RUNS)
  return (
    <section className="flex flex-col rounded-xl border border-border bg-card" data-testid="bizdev-cockpit-feed">
      <header className="flex items-center gap-2 border-b border-border px-4 py-3">
        <Bot className="size-4 text-status-info-icon" aria-hidden="true" />
        <h2 className="flex-1 text-sm font-semibold text-foreground">{t('bizdev_agents.cockpit.feed.title', 'Live agent feed')}</h2>
        {activeCount > 0 ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-status-info-bg px-2 py-0.5 text-xs font-medium text-status-info-text">
            <AgentPulse />
            {t('bizdev_agents.cockpit.feed.active', '{count} working', { count: String(activeCount) })}
          </span>
        ) : null}
      </header>
      <div className="max-h-96 overflow-y-auto p-2">
        {visible.length === 0 ? (
          <EmptyState
            size="sm"
            variant="subtle"
            icon={<Bot className="size-5" aria-hidden="true" />}
            title={t('bizdev_agents.cockpit.feed.emptyTitle', 'Agents are idle')}
            description={t('bizdev_agents.cockpit.feed.emptyDescription', 'Every search, research and draft run appears here live, newest first.')}
          />
        ) : (
          <ul className="space-y-1">
            {visible.map((run) => (
              <RunRow key={`${run.id}:${run.status}:${run.lastProcess}`} run={run} now={now} />
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
