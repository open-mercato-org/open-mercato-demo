"use client"

import * as React from 'react'
import { AlertTriangle, CheckCircle2, Hourglass, Sparkles } from 'lucide-react'

export type NextStepTone = 'info' | 'warning' | 'success' | 'error'

const TONE_CLASSES: Record<NextStepTone, { box: string; icon: string; eyebrow: string }> = {
  info: { box: 'border-status-info-border bg-status-info-bg', icon: 'text-status-info-icon', eyebrow: 'text-status-info-text' },
  warning: { box: 'border-status-warning-border bg-status-warning-bg', icon: 'text-status-warning-icon', eyebrow: 'text-status-warning-text' },
  success: { box: 'border-status-success-border bg-status-success-bg', icon: 'text-status-success-icon', eyebrow: 'text-status-success-text' },
  error: { box: 'border-status-error-border bg-status-error-bg', icon: 'text-status-error-icon', eyebrow: 'text-status-error-text' },
}

const TONE_ICONS: Record<NextStepTone, React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>> = {
  info: Sparkles,
  warning: Hourglass,
  success: CheckCircle2,
  error: AlertTriangle,
}

type NextStepCalloutProps = {
  tone?: NextStepTone
  eyebrow: string
  description: React.ReactNode
  action?: React.ReactNode
  testId?: string
}

export function NextStepCallout({ tone = 'info', eyebrow, description, action, testId }: NextStepCalloutProps) {
  const classes = TONE_CLASSES[tone]
  const Icon = TONE_ICONS[tone]
  return (
    <div className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 ${classes.box}`} data-testid={testId ?? 'nordis-next-step'} data-tone={tone}>
      <div className="flex min-w-0 items-start gap-3">
        <Icon className={`mt-0.5 size-5 shrink-0 ${classes.icon}`} aria-hidden />
        <div className="min-w-0 space-y-0.5">
          <div className={`text-xs font-semibold uppercase tracking-wide ${classes.eyebrow}`}>{eyebrow}</div>
          <div className="text-sm text-foreground">{description}</div>
        </div>
      </div>
      {action}
    </div>
  )
}
