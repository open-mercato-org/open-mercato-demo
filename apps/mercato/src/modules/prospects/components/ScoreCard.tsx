"use client"

import * as React from 'react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import type { ScoreBreakdown, ScoreCriterion } from '../lib/scorer'
import { BandChip, NextActionLabel } from './badges'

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
}

const STATUS_CLASS: Record<string, string> = {
  match: 'text-status-success-text',
  partial: 'text-status-warning-text',
  miss: 'text-status-error-text',
  unknown: 'text-muted-foreground',
}

function CriterionRow({ group, criterion }: { group: string; criterion: ScoreCriterion }) {
  const t = useT()
  const label = criterion.key.startsWith('trigger:')
    ? t('prospects.score.criteria.trigger', 'Trigger {key}', { key: criterion.key.replace(/^trigger:/, '') })
    : t(`prospects.score.criteria.${criterion.key}`, criterion.key)
  const actual = criterion.actual === null ? t('prospects.score.unknown', 'unknown') : String(criterion.actual)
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

function Section({ title, value, group, criteria }: { title: string; value: number | null; group: string; criteria: ScoreCriterion[] }) {
  return (
    <div className="space-y-2 rounded-md border border-border p-3">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium">{title}</span>
        <span className="text-lg font-semibold tabular-nums">{value ?? '—'}</span>
      </div>
      <ul className="space-y-1">
        {criteria.map((criterion) => (
          <CriterionRow key={`${group}:${criterion.key}`} group={group} criterion={criterion} />
        ))}
      </ul>
    </div>
  )
}

export function ScoreCard(props: ScoreCardProps) {
  const t = useT()
  const breakdown = props.breakdown
  return (
    <div className="space-y-3" data-testid="prospect-score-card">
      <div className="flex flex-wrap items-center gap-3">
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
          <p className="text-sm text-muted-foreground">
            {t('prospects.score.weights', 'Weights: Fit {fit} · Warmth {warmth} · Timing {timing}', {
              fit: breakdown.weights.fit,
              warmth: breakdown.weights.warmth,
              timing: breakdown.weights.timing,
            })}
          </p>
          <div className="grid gap-3 md:grid-cols-3">
            <Section title={t('prospects.score.fit', 'Fit')} value={props.fit} group="fit" criteria={breakdown.fit} />
            <Section title={t('prospects.score.warmth', 'Warmth')} value={props.warmth} group="warmth" criteria={breakdown.warmth} />
            <Section title={t('prospects.score.timing', 'Timing')} value={props.timing} group="timing" criteria={breakdown.timing} />
          </div>
          <p className="text-sm text-muted-foreground" data-testid="prospect-warmth-level">
            {breakdown.warmthDerived
              ? t('prospects.warmth.derivedLabel', 'Warmth {level} (derived from connections)', {
                  level: t(`prospects.warmth.levels.${breakdown.warmthLevel}`, breakdown.warmthLevel),
                })
              : t('prospects.warmth.ownerLabel', 'Warmth {level} (owner decision)', {
                  level: t(`prospects.warmth.levels.${breakdown.warmthLevel}`, breakdown.warmthLevel),
                })}
            {props.bestConnectionName
              ? ` · ${t('prospects.warmth.knownBy', '{name} knows them (connections import)', { name: props.bestConnectionName })}`
              : ''}
          </p>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">{t('prospects.score.notScored', 'Not scored yet — the strategy has no published version.')}</p>
      )}
    </div>
  )
}
