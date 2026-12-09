"use client"

import * as React from 'react'
import Link from 'next/link'
import { AlertTriangle, UserRound } from 'lucide-react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { CircularProgress } from '@open-mercato/ui/primitives/progress'
import type { FunnelCard as FunnelCardModel } from '../../lib/cockpitModel'
import { AgentPulse } from './AgentPulse'
import { BandChip, bandTone } from './BandChip'

const AGENT_WORKING: Record<string, { key: string; fallback: string }> = {
  scout: { key: 'bizdev_agents.cockpit.card.agent.scout', fallback: 'Scout is looking…' },
  research: { key: 'bizdev_agents.cockpit.card.agent.research', fallback: 'Agent is researching…' },
  draft: { key: 'bizdev_agents.cockpit.card.agent.draft', fallback: 'Agent is drafting…' },
}

export function FunnelCard({ card, moved }: { card: FunnelCardModel; moved: boolean }) {
  const t = useT()
  const working = card.agentProcess ? AGENT_WORKING[card.agentProcess] ?? AGENT_WORKING.research : null
  const name = card.companyName ?? card.domain ?? t('bizdev_agents.cockpit.card.unnamed', 'Unnamed company')
  const frame = working
    ? 'border-status-info-border bg-status-info-bg'
    : moved
      ? 'border-status-success-border bg-card ring-2 ring-status-success-border'
      : 'border-border bg-card'
  return (
    <Link
      href={card.href}
      className={`group block rounded-lg border p-2.5 shadow-xs transition-all duration-500 animate-in fade-in slide-in-from-left-2 hover:-translate-y-0.5 hover:shadow-md ${frame}`}
      data-testid="bizdev-cockpit-card"
      data-stage={card.stage}
      data-company-id={card.id}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          <p className="truncate text-sm font-semibold text-foreground group-hover:underline" title={name}>
            {name}
          </p>
          {card.domain && card.companyName ? <p className="truncate text-xs text-muted-foreground">{card.domain}</p> : null}
        </div>
        {card.lead?.score !== null && card.lead?.score !== undefined ? (
          <CircularProgress
            value={card.lead.score}
            size="sm"
            tone={bandTone(card.lead.band)}
            showValue
            ariaLabel={t('bizdev_agents.cockpit.card.score', 'Score {score}', { score: String(Math.round(card.lead.score)) })}
          >
            {Math.round(card.lead.score)}
          </CircularProgress>
        ) : null}
      </div>
      {card.lead ? (
        <div className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
          <UserRound className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 truncate">
            <span className="font-medium text-foreground">{card.lead.personName ?? t('bizdev_agents.cockpit.card.unknownPerson', 'Unknown person')}</span>
            {card.lead.seatTitle ? ` · ${card.lead.seatTitle}` : ''}
          </span>
        </div>
      ) : null}
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <BandChip band={card.lead?.band ?? null} />
        {card.prospectCount > 1 ? (
          <span className="text-xs text-muted-foreground">
            {t('bizdev_agents.cockpit.card.morePeople', '+{count} more', { count: String(card.prospectCount - 1) })}
          </span>
        ) : null}
        {card.stage === 'scored' && card.prospectCount === 0 ? (
          <span className="text-xs text-muted-foreground">{t('bizdev_agents.cockpit.card.noChampion', 'No champion mapped yet')}</span>
        ) : null}
        {card.researchFailed ? (
          <span className="inline-flex items-center gap-1 text-xs text-status-error-text">
            <AlertTriangle className="size-3.5" aria-hidden="true" />
            {t('bizdev_agents.cockpit.card.researchFailed', 'Research failed')}
          </span>
        ) : null}
      </div>
      {working ? (
        <div className="mt-2 flex items-center gap-2 text-xs font-medium text-status-info-text" data-testid="bizdev-cockpit-card-agent">
          <AgentPulse />
          {t(working.key, working.fallback)}
        </div>
      ) : null}
    </Link>
  )
}
