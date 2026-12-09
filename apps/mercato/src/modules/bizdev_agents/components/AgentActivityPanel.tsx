"use client"

import * as React from 'react'
import Link from 'next/link'
import { AlertTriangle, Bot, CheckCircle2, Circle, Globe, Search, Sparkles, Wrench } from 'lucide-react'
import { Spinner } from '@open-mercato/ui/primitives/spinner'
import { Skeleton } from '@open-mercato/ui/primitives/skeleton'
import { useAppEvent } from '@open-mercato/ui/backend/injection/useAppEvent'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import {
  AGENT_ACTION_EVENT_ID,
  EMPTY_AGENT_ACTIVITY,
  WEB_SEARCH_PROGRESS_EVENT_ID,
  applyAgentActionEvent,
  applyWebSearchProgressEvent,
  buildActivityStages,
  formatElapsed,
  isRunActive,
  isRunFailed,
  parseAgentActionEvent,
  parseWebSearchProgressEvent,
  readResearchSummary,
  readScoutSummary,
  toActivityProcess,
  type ActivityProcess,
  type ActivityStageState,
  type AgentActivityEntry,
  type AgentActivityState,
} from '../lib/agentActivity'
import type { PipelineRunItem } from './api'

const AGENT_LABELS: Record<ActivityProcess, { key: string; fallback: string }> = {
  scout: { key: 'bizdev_agents.activity.agent.scout', fallback: 'Company scout' },
  research: { key: 'bizdev_agents.activity.agent.research', fallback: 'Company researcher' },
  draft: { key: 'bizdev_agents.activity.agent.draft', fallback: 'Message drafter' },
}

const RUNNING_HEADLINES: Record<ActivityProcess, { key: string; fallback: string }> = {
  scout: { key: 'bizdev_agents.activity.headline.scout', fallback: '{agent} is searching the live web · {elapsed}' },
  research: { key: 'bizdev_agents.activity.headline.research', fallback: '{agent} is reading sources · {elapsed}' },
  draft: { key: 'bizdev_agents.activity.headline.draft', fallback: '{agent} is writing a first message · {elapsed}' },
}

const SKELETON_CARDS = ['first', 'second', 'third']

function useElapsed(startedAt: string | null, finishedAt: string | null, running: boolean): number {
  const startMs = React.useMemo(() => {
    const parsed = startedAt ? Date.parse(startedAt) : Number.NaN
    return Number.isFinite(parsed) ? parsed : Date.now()
  }, [startedAt])
  const [now, setNow] = React.useState(() => Date.now())
  React.useEffect(() => {
    if (!running) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [running])
  if (!running && finishedAt) {
    const endMs = Date.parse(finishedAt)
    if (Number.isFinite(endMs)) return endMs - startMs
  }
  return now - startMs
}

function PulseDot() {
  return (
    <span className="relative flex size-4 items-center justify-center" aria-hidden="true">
      <span className="absolute inline-flex size-3 animate-ping rounded-full bg-status-info-icon opacity-60" />
      <span className="relative inline-flex size-2 rounded-full bg-status-info-icon" />
    </span>
  )
}

function StageIcon({ state }: { state: ActivityStageState }) {
  if (state === 'done') return <CheckCircle2 className="size-4 text-status-success-icon" aria-hidden="true" />
  if (state === 'active') return <PulseDot />
  if (state === 'error') return <AlertTriangle className="size-4 text-status-error-icon" aria-hidden="true" />
  return <Circle className="size-4 text-muted-foreground" aria-hidden="true" />
}

function EntryIcon({ entry }: { entry: AgentActivityEntry }) {
  const className = 'size-4 shrink-0 text-muted-foreground'
  if (entry.kind === 'search') return <Search className={className} aria-hidden="true" />
  if (entry.kind === 'fetch') return <Globe className={className} aria-hidden="true" />
  if (entry.kind === 'thinking') return <Sparkles className={className} aria-hidden="true" />
  return <Wrench className={className} aria-hidden="true" />
}

function hostOf(url: string | null): string | null {
  if (!url) return null
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

function ActivityEntryRow({ entry }: { entry: AgentActivityEntry }) {
  const t = useT()
  let text: string
  if (entry.kind === 'search') {
    text = entry.label
      ? t('bizdev_agents.activity.entry.search', 'Searching: “{query}”', { query: entry.label })
      : t('bizdev_agents.activity.entry.searchAny', 'Searching the web')
  } else if (entry.kind === 'fetch') {
    const host = hostOf(entry.label)
    text = host
      ? t('bizdev_agents.activity.entry.fetch', 'Reading {host}', { host })
      : t('bizdev_agents.activity.entry.fetchAny', 'Reading a page')
  } else if (entry.kind === 'thinking') {
    text = t('bizdev_agents.activity.entry.thinking', 'Reasoning over what it found')
  } else {
    text = t('bizdev_agents.activity.entry.tool', 'Using {tool}', { tool: entry.tool ?? '' })
  }
  return (
    <li
      className="flex items-center gap-2 rounded-md px-2 py-1.5 animate-in fade-in slide-in-from-bottom-1 duration-500 hover:bg-muted"
      data-kind={entry.kind}
      data-status={entry.status}
    >
      <EntryIcon entry={entry} />
      <span className="min-w-0 truncate" title={entry.label ?? undefined}>{text}</span>
      {entry.resultCount !== null ? (
        <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
          {t('bizdev_agents.activity.entry.results', '{count} results', { count: String(entry.resultCount) })}
        </span>
      ) : null}
      <span className="ml-auto shrink-0">
        {entry.status === 'running' ? (
          <Spinner size="sm" />
        ) : entry.status === 'error' ? (
          <AlertTriangle className="size-4 text-status-warning-icon" aria-hidden="true" />
        ) : (
          <CheckCircle2 className="size-4 text-status-success-icon" aria-hidden="true" />
        )}
      </span>
    </li>
  )
}

function CandidateSkeletons() {
  const t = useT()
  return (
    <div className="space-y-2" data-testid="bizdev-agent-activity-skeletons">
      <p className="text-xs opacity-80">
        {t('bizdev_agents.activity.candidatesPlaceholder', 'Candidate companies will appear here')}
      </p>
      <div className="grid gap-2 sm:grid-cols-3">
        {SKELETON_CARDS.map((card) => (
          <div key={card} className="flex items-start gap-3 rounded-md border border-border bg-background p-3">
            <Skeleton shape="circle" className="size-8 shrink-0" />
            <Skeleton shape="text" lines={2} />
          </div>
        ))}
      </div>
    </div>
  )
}

export type AgentActivityPanelProps = {
  run: PipelineRunItem
  followWebSearch?: boolean
  companiesHref?: string
  compact?: boolean
}

export function AgentActivityPanel({ run, followWebSearch = false, companiesHref, compact = false }: AgentActivityPanelProps) {
  const t = useT()
  const running = isRunActive(run.status)
  const failed = isRunFailed(run.status)
  const process = toActivityProcess(run.lastProcess)
  const instanceId = run.workflowInstanceId
  const [activity, setActivity] = React.useState<AgentActivityState>(EMPTY_AGENT_ACTIVITY)

  React.useEffect(() => {
    setActivity(EMPTY_AGENT_ACTIVITY)
  }, [instanceId])

  useAppEvent(
    AGENT_ACTION_EVENT_ID,
    (event) => {
      const parsed = parseAgentActionEvent(event.payload)
      if (!parsed || !instanceId || parsed.instanceId !== instanceId) return
      setActivity((current) => applyAgentActionEvent(current, parsed))
    },
    [instanceId],
  )

  useAppEvent(
    WEB_SEARCH_PROGRESS_EVENT_ID,
    (event) => {
      if (!followWebSearch || !running) return
      const parsed = parseWebSearchProgressEvent(event.payload)
      if (!parsed) return
      setActivity((current) => applyWebSearchProgressEvent(current, parsed))
    },
    [followWebSearch, running],
  )

  const elapsedMs = useElapsed(run.startedAt, run.finishedAt, running)
  const elapsed = formatElapsed(elapsedMs)
  const agent = AGENT_LABELS[process]
  const agentName = t(agent.key, agent.fallback)
  const stages = buildActivityStages(run)
  const scoutSummary = process === 'scout' ? readScoutSummary(run.details) : null
  const researchSummary = process === 'research' ? readResearchSummary(run.details) : null
  const runningHeadline = RUNNING_HEADLINES[process]

  const headline = running
    ? run.status === 'queued'
      ? t('bizdev_agents.activity.queued', '{agent} is starting… · {elapsed}', { agent: agentName, elapsed })
      : t(runningHeadline.key, runningHeadline.fallback, { agent: agentName, elapsed })
    : failed
      ? t('bizdev_agents.activity.failed', '{agent} stopped after {elapsed}', { agent: agentName, elapsed })
      : t('bizdev_agents.activity.finished', '{agent} finished in {elapsed}', { agent: agentName, elapsed })

  const tone = failed
    ? 'border-status-error-border bg-status-error-bg text-status-error-text'
    : running
      ? 'border-status-info-border bg-status-info-bg text-status-info-text'
      : 'border-status-success-border bg-status-success-bg text-status-success-text'

  const showFeed = activity.entries.length > 0 && (running || !compact)

  return (
    <section
      className={`space-y-3 rounded-lg border px-4 py-3 text-sm shadow-sm transition-colors duration-500 ${tone}`}
      data-testid="bizdev-agent-activity"
      data-status={run.status}
      data-process={process}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {running ? <Spinner size="sm" /> : failed ? <AlertTriangle className="size-4" aria-hidden="true" /> : <CheckCircle2 className="size-4" aria-hidden="true" />}
        <Bot className="size-4" aria-hidden="true" />
        <span className="font-medium">{headline}</span>
        {activity.searches > 0 || activity.fetches > 0 ? (
          <span className="rounded-full bg-background px-2 py-0.5 text-xs text-muted-foreground" data-testid="bizdev-agent-activity-counters">
            {t('bizdev_agents.activity.counters', '{searches} searches · {fetches} pages read', {
              searches: String(activity.searches),
              fetches: String(activity.fetches),
            })}
          </span>
        ) : null}
      </div>

      {!compact || running ? (
        <ol className="flex flex-wrap items-center gap-x-2 gap-y-1.5" data-testid="bizdev-agent-activity-stages">
          {stages.map((stage, index) => (
            <li
              key={stage.id}
              className={`flex items-center gap-2 transition-opacity duration-500 ${stage.state === 'pending' ? 'opacity-60' : ''}`}
              data-state={stage.state}
            >
              {index > 0 ? <span className="h-px w-6 bg-current opacity-30" aria-hidden="true" /> : null}
              <StageIcon state={stage.state} />
              <span className={stage.state === 'active' ? 'font-semibold' : undefined}>{t(stage.labelKey, stage.fallback)}</span>
            </li>
          ))}
        </ol>
      ) : null}

      {showFeed ? (
        <ul className="space-y-0.5 rounded-md border border-border bg-background p-1 text-foreground" data-testid="bizdev-agent-activity-feed">
          {activity.entries.map((entry) => (
            <ActivityEntryRow key={entry.key} entry={entry} />
          ))}
        </ul>
      ) : running ? (
        <p className="text-xs opacity-80">
          {t(
            'bizdev_agents.activity.waiting',
            'The agent is searching and reading public sources. Each search and page it reads appears here as it finishes.',
          )}
        </p>
      ) : null}

      {running && process === 'scout' ? <CandidateSkeletons /> : null}

      {failed && run.errorMessage ? <p className="text-xs">{run.errorMessage}</p> : null}

      {!running && scoutSummary ? (
        <p data-testid="bizdev-agent-activity-summary">
          {t('bizdev_agents.activity.summary', 'Found {found} · added {added} · already known {alreadyKnown} · dropped {dropped}', {
            found: String(scoutSummary.found),
            added: String(scoutSummary.added),
            alreadyKnown: String(scoutSummary.alreadyKnown),
            dropped: String(scoutSummary.dropped),
          })}
          {scoutSummary.added > 0 ? (
            <>
              {' · '}
              <Link className="font-medium underline underline-offset-2" href={companiesHref ?? '/backend/prospects/companies'}>
                {t('bizdev_agents.activity.openCompanies', 'Research starts for each new company — open companies')}
              </Link>
            </>
          ) : null}
        </p>
      ) : null}

      {!running && researchSummary ? (
        <p data-testid="bizdev-agent-activity-summary">
          {t('bizdev_agents.activity.researchSummary', 'Saved {facts} facts ({confirmed} confirmed · {likely} likely) · {seats} people mapped', {
            facts: String(researchSummary.facts),
            confirmed: String(researchSummary.confirmed),
            likely: String(researchSummary.likely),
            seats: String(researchSummary.seats),
          })}
        </p>
      ) : null}

      {run.agentRunId ? (
        <Link className="text-xs underline underline-offset-2" href={`/backend/traces/${encodeURIComponent(run.agentRunId)}`}>
          {t('bizdev_agents.activity.viewTrace', 'View the full agent trace')}
        </Link>
      ) : null}
    </section>
  )
}
