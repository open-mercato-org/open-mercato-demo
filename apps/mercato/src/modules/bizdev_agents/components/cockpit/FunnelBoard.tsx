"use client"

import * as React from 'react'
import { Building2, CheckCheck, Handshake, Maximize2, Microscope, Minimize2, Send, Target } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { FUNNEL_STAGES, detectStageMoves, groupByStage, type FunnelCard as FunnelCardModel, type FunnelStage } from '../../lib/cockpitModel'
import { FunnelCard } from './FunnelCard'

const MOVE_HIGHLIGHT_MS = 4000

type StageDefinition = {
  icon: LucideIcon
  iconClassName: string
  label: { key: string; fallback: string }
  hint: { key: string; fallback: string }
  empty: { key: string; fallback: string }
}

const STAGES: Record<FunnelStage, StageDefinition> = {
  found: {
    icon: Building2,
    iconClassName: 'text-muted-foreground',
    label: { key: 'bizdev_agents.cockpit.stage.found', fallback: 'Found' },
    hint: { key: 'bizdev_agents.cockpit.stage.foundHint', fallback: 'Waiting for research' },
    empty: { key: 'bizdev_agents.cockpit.stage.foundEmpty', fallback: 'Click “Find companies” and the scout fills this column from the live web.' },
  },
  researching: {
    icon: Microscope,
    iconClassName: 'text-status-info-icon',
    label: { key: 'bizdev_agents.cockpit.stage.researching', fallback: 'Researching' },
    hint: { key: 'bizdev_agents.cockpit.stage.researchingHint', fallback: 'Agent reads sources' },
    empty: { key: 'bizdev_agents.cockpit.stage.researchingEmpty', fallback: 'Nothing in research right now. New companies are picked up automatically.' },
  },
  scored: {
    icon: Target,
    iconClassName: 'text-status-warning-icon',
    label: { key: 'bizdev_agents.cockpit.stage.scored', fallback: 'Scored' },
    hint: { key: 'bizdev_agents.cockpit.stage.scoredHint', fallback: 'Hot · Warm · Nurture' },
    empty: { key: 'bizdev_agents.cockpit.stage.scoredEmpty', fallback: 'Scored champions land here once research maps the right people.' },
  },
  draft_ready: {
    icon: CheckCheck,
    iconClassName: 'text-status-warning-icon',
    label: { key: 'bizdev_agents.cockpit.stage.draftReady', fallback: 'Draft ready' },
    hint: { key: 'bizdev_agents.cockpit.stage.draftReadyHint', fallback: 'Needs your approval' },
    empty: { key: 'bizdev_agents.cockpit.stage.draftReadyEmpty', fallback: 'No drafts waiting. The drafter writes one for every hot champion.' },
  },
  in_outreach: {
    icon: Send,
    iconClassName: 'text-status-info-icon',
    label: { key: 'bizdev_agents.cockpit.stage.inOutreach', fallback: 'In outreach' },
    hint: { key: 'bizdev_agents.cockpit.stage.inOutreachHint', fallback: 'Approved and sent' },
    empty: { key: 'bizdev_agents.cockpit.stage.inOutreachEmpty', fallback: 'Approve a draft on the right to start the conversation.' },
  },
  converted: {
    icon: Handshake,
    iconClassName: 'text-status-success-icon',
    label: { key: 'bizdev_agents.cockpit.stage.converted', fallback: 'Converted' },
    hint: { key: 'bizdev_agents.cockpit.stage.convertedHint', fallback: 'Deal or project' },
    empty: { key: 'bizdev_agents.cockpit.stage.convertedEmpty', fallback: 'Booked calls turn into deals and projects here.' },
  },
}

function useMovedCards(cards: FunnelCardModel[], resetKey: string | null): Set<string> {
  const previous = React.useRef<Map<string, FunnelStage>>(new Map())
  const previousKey = React.useRef<string | null>(resetKey)
  const [moved, setMoved] = React.useState<Set<string>>(new Set())

  React.useEffect(() => {
    if (previousKey.current !== resetKey) {
      previousKey.current = resetKey
      previous.current = new Map()
    }
    const changes = detectStageMoves(previous.current, cards)
    previous.current = new Map(cards.map((card) => [card.id, card.stage]))
    if (changes.size === 0) return
    setMoved(changes)
    const timer = setTimeout(() => setMoved(new Set()), MOVE_HIGHLIGHT_MS)
    return () => clearTimeout(timer)
  }, [cards, resetKey])

  return moved
}

const EXPANDED_PLACEMENT = ['xl:col-start-1', 'xl:col-start-1', 'xl:col-start-2', 'xl:col-start-3', 'xl:col-start-4', 'xl:col-start-4'] as const

type StageColumnProps = {
  stage: FunnelStage
  cards: FunnelCardModel[]
  moved: Set<string>
  expanded?: boolean
  onToggle: () => void
}

function StageColumn({ stage, cards, moved, expanded = false, onToggle }: StageColumnProps) {
  const t = useT()
  const definition = STAGES[stage]
  const Icon = definition.icon
  const ToggleIcon = expanded ? Minimize2 : Maximize2
  const working = cards.filter((card) => card.agentProcess).length
  const label = t(definition.label.key, definition.label.fallback)
  return (
    <section
      className={`group/column flex min-w-0 flex-col rounded-xl border ${
        expanded
          ? 'h-full border-ring bg-background shadow-2xl animate-in fade-in zoom-in-95 duration-200'
          : cards.length === 0
            ? 'border-border bg-muted/20'
            : 'border-border bg-muted/40'
      }`}
      data-testid={expanded ? `bizdev-cockpit-column-${stage}-expanded` : `bizdev-cockpit-column-${stage}`}
      aria-label={label}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        title={expanded ? t('bizdev_agents.cockpit.column.collapse', 'Collapse') : t('bizdev_agents.cockpit.column.expand', 'Expand column')}
        className="flex w-full items-center gap-1.5 rounded-t-xl border-b border-border px-2.5 py-2 text-left transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Icon className={`size-4 shrink-0 ${definition.iconClassName}`} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-semibold text-foreground">{label}</h3>
          <p className="truncate text-xs text-muted-foreground">{t(definition.hint.key, definition.hint.fallback)}</p>
        </div>
        <ToggleIcon
          className={`size-3.5 shrink-0 text-muted-foreground ${expanded ? '' : 'hidden group-hover/column:block'}`}
          aria-hidden="true"
        />
        <span
          key={cards.length}
          className="inline-flex min-w-7 animate-in zoom-in-50 justify-center rounded-full bg-background px-2 py-0.5 text-xs font-semibold text-foreground shadow-xs"
        >
          {cards.length}
        </span>
      </button>
      {working > 0 ? (
        <div className="border-b border-border bg-status-info-bg px-3 py-1 text-xs font-medium text-status-info-text">
          {t('bizdev_agents.cockpit.column.working', '{count} agent runs in progress', { count: String(working) })}
        </div>
      ) : null}
      <div
        className={
          expanded
            ? 'grid min-h-0 flex-1 auto-rows-min grid-cols-1 gap-2 overflow-y-auto p-3 sm:grid-cols-2'
            : `flex max-h-128 flex-1 flex-col gap-1.5 overflow-y-auto p-1.5 ${cards.length === 0 ? '' : 'min-h-40'}`
        }
      >
        {cards.length === 0 ? (
          <div
            className={`flex items-start gap-2 rounded-lg border border-dashed border-border px-2.5 py-2 ${expanded ? 'sm:col-span-2' : ''}`}
            data-testid={`bizdev-cockpit-column-${stage}-empty`}
          >
            <Icon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <div className="min-w-0 space-y-0.5">
              <p className="text-xs font-medium text-muted-foreground">{t('bizdev_agents.cockpit.column.emptyTitle', 'Nothing here yet')}</p>
              <p className={`text-xs text-muted-foreground ${expanded ? '' : 'line-clamp-2'}`}>{t(definition.empty.key, definition.empty.fallback)}</p>
            </div>
          </div>
        ) : (
          cards.map((card) => <FunnelCard key={`${card.id}:${card.stage}`} card={card} moved={moved.has(card.id)} />)
        )}
      </div>
    </section>
  )
}

export function FunnelBoard({ cards, strategyId }: { cards: FunnelCardModel[]; strategyId: string | null }) {
  const t = useT()
  const grouped = React.useMemo(() => groupByStage(cards), [cards])
  const moved = useMovedCards(cards, strategyId)
  const [expanded, setExpanded] = React.useState<FunnelStage | null>(null)
  const toggle = React.useCallback((stage: FunnelStage) => setExpanded((current) => (current === stage ? null : stage)), [])

  React.useEffect(() => {
    if (!expanded) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExpanded(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [expanded])

  const expandedIndex = expanded ? FUNNEL_STAGES.indexOf(expanded) : -1
  return (
    <div className="relative" data-testid="bizdev-cockpit-funnel">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
        {FUNNEL_STAGES.map((stage) => (
          <StageColumn key={stage} stage={stage} cards={grouped[stage]} moved={moved} onToggle={() => toggle(stage)} />
        ))}
      </div>
      {expanded ? (
        <div className="absolute inset-0 z-20 grid grid-cols-6 gap-2">
          <button
            type="button"
            aria-label={t('bizdev_agents.cockpit.column.collapse', 'Collapse')}
            onClick={() => setExpanded(null)}
            className="absolute inset-0 cursor-default rounded-xl bg-background/50 backdrop-blur-sm animate-in fade-in duration-200"
          />
          <div className={`relative col-span-6 min-h-0 xl:col-span-3 ${EXPANDED_PLACEMENT[expandedIndex] ?? ''}`}>
            <StageColumn stage={expanded} cards={grouped[expanded]} moved={moved} expanded onToggle={() => setExpanded(null)} />
          </div>
        </div>
      ) : null}
    </div>
  )
}
