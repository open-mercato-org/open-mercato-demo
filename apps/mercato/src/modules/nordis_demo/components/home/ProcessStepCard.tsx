"use client"

import * as React from 'react'
import { StatusBadge, type StatusBadgeVariant } from '@open-mercato/ui/primitives/status-badge'

export type ProcessTone = 'agent' | 'gate' | 'human' | 'system'

const TONE_CLASSES: Record<ProcessTone, { box: string; icon: string; variant: StatusBadgeVariant }> = {
  agent: { box: 'bg-status-info-bg', icon: 'text-status-info-icon', variant: 'info' },
  gate: { box: 'bg-status-warning-bg', icon: 'text-status-warning-icon', variant: 'warning' },
  human: { box: 'bg-status-success-bg', icon: 'text-status-success-icon', variant: 'success' },
  system: { box: 'bg-muted', icon: 'text-muted-foreground', variant: 'neutral' },
}

type ProcessStepCardProps = {
  step: number
  tone: ProcessTone
  icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>
  title: string
  performer: string
  description: string
  why?: string
  testId?: string
}

export function ProcessStepCard({ step, tone, icon: Icon, title, performer, description, why, testId }: ProcessStepCardProps) {
  const classes = TONE_CLASSES[tone]
  return (
    <li className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4" data-testid={testId} data-tone={tone}>
      <div className="flex items-start justify-between gap-2">
        <span data-nordis-chamfer="sm" className={`flex size-9 shrink-0 items-center justify-center rounded-md ${classes.box}`}>
          <Icon className={`size-5 ${classes.icon}`} aria-hidden />
        </span>
        <span className="text-xs font-semibold text-muted-foreground">{step}</span>
      </div>
      <div className="space-y-1">
        <h3 className="text-sm font-semibold leading-snug">{title}</h3>
        <StatusBadge variant={classes.variant}>{performer}</StatusBadge>
      </div>
      <p className="text-sm text-muted-foreground">{description}</p>
      {why ? <p className="mt-auto border-t border-border pt-2 text-xs text-muted-foreground">{why}</p> : null}
    </li>
  )
}
