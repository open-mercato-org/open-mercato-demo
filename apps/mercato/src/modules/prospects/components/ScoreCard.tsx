"use client"

import * as React from 'react'
import { ChevronDown, ChevronRight, Flame } from 'lucide-react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { Avatar } from '@open-mercato/ui/primitives/avatar'
import { Button } from '@open-mercato/ui/primitives/button'
import { Progress, type ProgressTone } from '@open-mercato/ui/primitives/progress'
import { StatusBadge, type StatusBadgeVariant } from '@open-mercato/ui/primitives/status-badge'
import type { ScoreBreakdown, ScoreCriterion } from '../lib/scorer'
import { BandChip, NextActionLabel } from './badges'
import { daysAgoLabel, isTriggerKey, triggerLabel } from './labels'

type ScoreCardProps = {
  fit: number | null
  warmth: number | null
  timing: number | null
  weighted: number | null
  band: string | null
  nextAction: string | null
  breakdown: ScoreBreakdown | null
  introName?: string | null
  bestConnectionName?: string | null
  awaitingResearch?: boolean
  layout?: 'grid' | 'stack'
}

const WARMTH_VARIANTS: Record<string, StatusBadgeVariant> = {
  cold: 'neutral',
  acquaintance: 'info',
  connected: 'info',
  ally: 'success',
  advocate: 'success',
}

const STATUS_CLASS: Record<string, string> = {
  match: 'text-status-success-text',
  partial: 'text-status-warning-text',
  miss: 'text-status-error-text',
  unknown: 'text-muted-foreground',
}

export function scoreTone(value: number | null): ProgressTone {
  if (value === null) return 'muted'
  if (value >= 70) return 'success'
  if (value >= 40) return 'warning'
  return 'destructive'
}

function CriterionRow({ group, criterion }: { group: string; criterion: ScoreCriterion }) {
  const t = useT()
  const isTrigger = group === 'timing' || isTriggerKey(criterion.key)
  const label = isTrigger ? triggerLabel(t, criterion.key) : t(`prospects.score.criteria.${criterion.key}`, criterion.key)
  let actual: string
  if (criterion.actual === null) actual = t('prospects.score.notFound', 'not found yet')
  else if (isTrigger && typeof criterion.actual === 'number') actual = daysAgoLabel(t, criterion.actual)
  else actual = String(criterion.actual)
  return (
    <li className="flex items-baseline justify-between gap-3 text-sm" data-testid={`score-${group}-${criterion.key}`}>
      <span className="min-w-0 truncate">
        {label}
        <span className={`ml-2 ${STATUS_CLASS[criterion.status] ?? ''}`}>{actual}</span>
      </span>
      <span className="shrink-0 tabular-nums text-muted-foreground">
        {criterion.points}/{criterion.maxPoints}
      </span>
    </li>
  )
}

function Section({
  title,
  value,
  group,
  criteria,
  layout,
}: {
  title: string
  value: number | null
  group: string
  criteria: ScoreCriterion[]
  layout: 'grid' | 'stack'
}) {
  const t = useT()
  const [expanded, setExpanded] = React.useState(false)
  const known = criteria.filter((criterion) => criterion.status !== 'unknown')
  const unknown = criteria.filter((criterion) => criterion.status === 'unknown')
  return (
    <div className={layout === 'stack' ? 'space-y-2 py-3 first:pt-0 last:pb-0' : 'space-y-2 rounded-md border border-border p-3'}>
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium">{title}</span>
        <span className="text-base font-semibold tabular-nums">{value ?? '—'}</span>
      </div>
      <Progress value={value ?? 0} size="sm" tone={scoreTone(value)} aria-label={title} />
      {known.length > 0 || expanded ? (
        <ul className="space-y-1">
          {known.map((criterion) => (
            <CriterionRow key={`${group}:${criterion.key}`} group={group} criterion={criterion} />
          ))}
          {expanded
            ? unknown.map((criterion) => <CriterionRow key={`${group}:${criterion.key}`} group={group} criterion={criterion} />)
            : null}
        </ul>
      ) : null}
      {unknown.length > 0 ? (
        <Button
          type="button"
          size="2xs"
          variant="muted"
          className="-ml-1.5"
          onClick={() => setExpanded((current) => !current)}
          aria-expanded={expanded}
          data-testid={`score-${group}-unknown-toggle`}
        >
          {expanded ? <ChevronDown className="size-3" aria-hidden /> : <ChevronRight className="size-3" aria-hidden />}
          {unknown.length === 1
            ? t('prospects.score.unknownCollapsedOne', '1 signal not found yet')
            : t('prospects.score.unknownCollapsed', '{count} signals not found yet', { count: unknown.length })}
        </Button>
      ) : null}
    </div>
  )
}

function WeightChip({ label, value }: { label: string; value: number }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground">
      {label}
      <span className="font-medium tabular-nums text-foreground">{value}</span>
    </span>
  )
}

export function ScoreCard(props: ScoreCardProps) {
  const t = useT()
  const breakdown = props.breakdown
  const layout = props.layout ?? 'grid'
  const warmthLevel = breakdown ? t(`prospects.warmth.levels.${breakdown.warmthLevel}`, breakdown.warmthLevel) : null
  return (
    <div className="space-y-4" data-testid="prospect-score-card">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-2xl font-semibold tabular-nums" data-testid="prospect-weighted-score">
          {props.weighted ?? '—'}
        </span>
        <BandChip band={props.band} />
        <span className="text-sm text-muted-foreground">
          {t('prospects.score.nextAction', 'Next action')}: <NextActionLabel action={props.nextAction} introName={props.introName} />
        </span>
      </div>
      {breakdown ? (
        <>
          <div className="flex flex-wrap items-center gap-2" data-testid="prospect-score-weights">
            <span className="text-xs text-muted-foreground">{t('prospects.score.weightsLabel', 'Weights')}</span>
            <WeightChip label={t('prospects.score.fit', 'Fit')} value={breakdown.weights.fit} />
            <WeightChip label={t('prospects.score.warmth', 'Warmth')} value={breakdown.weights.warmth} />
            <WeightChip label={t('prospects.score.timing', 'Timing')} value={breakdown.weights.timing} />
          </div>
          <div className={layout === 'stack' ? 'divide-y divide-border' : 'grid gap-3 md:grid-cols-3'}>
            <Section title={t('prospects.score.fit', 'Fit')} value={props.fit} group="fit" criteria={breakdown.fit} layout={layout} />
            <Section title={t('prospects.score.warmth', 'Warmth')} value={props.warmth} group="warmth" criteria={breakdown.warmth} layout={layout} />
            <Section title={t('prospects.score.timing', 'Timing')} value={props.timing} group="timing" criteria={breakdown.timing} layout={layout} />
          </div>
          <div className="space-y-2 rounded-lg bg-muted/40 px-3 py-2.5 text-sm" data-testid="prospect-warmth-level">
            <div className="flex flex-wrap items-center gap-2">
              <Flame className="size-4 text-muted-foreground" aria-hidden />
              <span className="text-muted-foreground">{t('prospects.score.warmth', 'Warmth')}</span>
              <StatusBadge variant={WARMTH_VARIANTS[breakdown.warmthLevel] ?? 'neutral'}>{warmthLevel}</StatusBadge>
              <span className="text-xs text-muted-foreground">
                {breakdown.warmthDerived
                  ? t('prospects.warmth.sourceDerived', 'derived from connections')
                  : t('prospects.warmth.sourceOwner', 'set by the owner')}
              </span>
            </div>
            {props.bestConnectionName ? (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Avatar label={props.bestConnectionName} size="xs" />
                <span>{t('prospects.warmth.knownBy', '{name} knows them (connections import)', { name: props.bestConnectionName })}</span>
              </div>
            ) : null}
          </div>
        </>
      ) : props.awaitingResearch ? (
        <p className="text-sm text-muted-foreground" data-testid="prospect-score-awaiting-research">
          {t('prospects.score.awaitingResearch', 'Scoring after research…')}
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">{t('prospects.score.notScored', 'Not scored yet — the strategy has no published version.')}</p>
      )}
    </div>
  )
}
