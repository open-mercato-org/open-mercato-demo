"use client"

import * as React from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { Avatar } from '@open-mercato/ui/primitives/avatar'
import { Button } from '@open-mercato/ui/primitives/button'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { BandChip, NextActionLabel, OutreachStateChip } from './badges'
import { ProspectManageActions } from './ProspectManageActions'
import { ScoreCard } from './ScoreCard'
import type { ProspectsAccess } from './useProspectsAccess'
import type { ProspectItem, TeamMember } from './types'

type ProspectCardProps = {
  prospect: ProspectItem
  access: ProspectsAccess
  team: TeamMember[]
  strategyName: string | null
  title?: React.ReactNode
  subtitle?: React.ReactNode
  avatarLabel?: string
  variant?: 'full' | 'compact'
  onChanged: () => void
  awaitingResearch?: boolean
  anchorId?: string
  expanded?: boolean
  onToggle?: () => void
  primaryAction?: React.ReactNode
  children?: React.ReactNode
}

export function ProspectCard({
  prospect,
  access,
  team,
  strategyName,
  title,
  subtitle,
  avatarLabel,
  variant = 'full',
  onChanged,
  awaitingResearch,
  anchorId,
  expanded,
  onToggle,
  primaryAction,
  children,
}: ProspectCardProps) {
  const t = useT()
  const unknownUser = t('prospects.card.unknownUser', 'Team member')
  const names = React.useMemo(
    () => new Map(team.map((member) => [member.id, member.name || member.email || unknownUser])),
    [team, unknownUser],
  )
  const compact = variant === 'compact'
  const bestConnection = prospect.breakdown?.bestConnection ?? null
  const collapsible = typeof onToggle === 'function'
  const showDetails = !collapsible || expanded === true
  const introName = prospect.introUserId ? names.get(prospect.introUserId) ?? null : null
  const showSummary = compact || (collapsible && !showDetails)
  const sectionClass = compact
    ? `scroll-mt-4 rounded-lg border transition-colors ${expanded ? 'border-primary/40 bg-background shadow-sm' : 'border-border bg-background hover:border-input'}`
    : collapsible && expanded
      ? 'scroll-mt-4 space-y-4 rounded-lg border border-primary bg-card p-4 shadow-sm'
      : 'scroll-mt-4 space-y-3 rounded-lg border border-border p-4'

  const toggle = collapsible ? (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      onClick={onToggle}
      aria-expanded={expanded === true}
      data-testid={`prospect-card-toggle-${prospect.id}`}
    >
      {expanded ? <ChevronUp className="size-4" aria-hidden /> : <ChevronDown className="size-4" aria-hidden />}
      {expanded ? t('prospects.card.collapse', 'Hide outreach') : t('prospects.card.expand', 'Show outreach')}
    </Button>
  ) : null

  const summary = showSummary ? (
    <div className="flex flex-wrap items-center gap-2">
      <OutreachStateChip state={prospect.outreachState} />
      <BandChip band={prospect.band} />
      <span className="text-sm font-semibold tabular-nums">{prospect.weightedScore ?? '—'}</span>
      <span className="text-sm text-muted-foreground">
        <NextActionLabel action={prospect.nextAction} introName={introName} />
      </span>
    </div>
  ) : null

  if (compact) {
    return (
      <section
        id={anchorId}
        className={sectionClass}
        data-testid={`prospect-card-${prospect.id}`}
        data-expanded={collapsible ? String(expanded === true) : undefined}
      >
        <header className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="flex min-w-0 items-center gap-3">
            <Avatar label={avatarLabel ?? t('prospects.companyDetail.contact', 'Contact')} size="md" />
            <div className="min-w-0 space-y-1">
              {title ? <div className="truncate font-medium">{title}</div> : null}
              {subtitle ? <div className="truncate text-xs text-muted-foreground">{subtitle}</div> : null}
              {summary}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {primaryAction}
            {toggle}
          </div>
        </header>
        {showDetails && children ? <div className="px-4 pb-4">{children}</div> : null}
      </section>
    )
  }

  return (
    <section
      id={anchorId}
      className={sectionClass}
      data-testid={`prospect-card-${prospect.id}`}
      data-expanded={collapsible ? String(expanded === true) : undefined}
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          {title ? <div className="font-medium">{title}</div> : null}
          <p className="text-sm text-muted-foreground">
            {strategyName ?? t('prospects.card.unknownStrategy', 'Strategy')}
            {' · '}
            {t('prospects.card.owner', 'Owner: {name}', {
              name: prospect.ownerUserId ? names.get(prospect.ownerUserId) ?? unknownUser : t('prospects.card.noOwner', 'Unassigned'),
            })}
            {prospect.operatorUserId
              ? ` · ${t('prospects.card.operator', 'Operator: {name}', { name: names.get(prospect.operatorUserId) ?? unknownUser })}`
              : ''}
          </p>
          {summary ?? (
            <div className="flex flex-wrap items-center gap-2">
              <OutreachStateChip state={prospect.outreachState} />
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {primaryAction}
          {toggle}
        </div>
      </header>
      {showDetails ? <ProspectManageActions prospect={prospect} access={access} onChanged={onChanged} /> : null}
      {showDetails ? (
        <ScoreCard
          fit={prospect.fitScore}
          warmth={prospect.warmthScore}
          timing={prospect.timingScore}
          weighted={prospect.weightedScore}
          band={prospect.band}
          nextAction={prospect.nextAction}
          breakdown={prospect.breakdown}
          introName={introName}
          bestConnectionName={bestConnection ? names.get(bestConnection.userId) ?? null : null}
          awaitingResearch={awaitingResearch}
        />
      ) : null}
      {showDetails ? children : null}
    </section>
  )
}

export default ProspectCard
