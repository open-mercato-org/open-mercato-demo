"use client"

import * as React from 'react'
import { Check, CircleDashed, Loader2, OctagonX } from 'lucide-react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { cn } from '@open-mercato/shared/lib/utils'
import { StepIndicator, type StepIndicatorStatus } from '@open-mercato/ui/primitives/step-indicator'
import { ActorBadge } from './ActorBadge'
import type { StepperStep } from './pipelineModel'

const STEP_FALLBACKS: Record<string, string> = {
  strategy: 'Strategy',
  company_in: 'Company in',
  research: 'Research',
  scoring: 'Scoring',
  hook_match: 'Hook match',
  draft: 'Draft',
  approval: 'Approval',
  log_convert: 'Log & convert',
}

function StepIcon({ state }: { state: StepperStep['state'] }) {
  if (state === 'done') return <Check className="h-4 w-4 text-status-success-icon" aria-hidden />
  if (state === 'current') return <Loader2 className="h-4 w-4 animate-spin text-status-info-icon" aria-hidden />
  if (state === 'blocked') return <OctagonX className="h-4 w-4 text-status-error-icon" aria-hidden />
  return <CircleDashed className="h-4 w-4 text-muted-foreground" aria-hidden />
}

const INDICATOR_STATUS: Record<StepperStep['state'], StepIndicatorStatus> = {
  done: 'complete',
  current: 'current',
  blocked: 'error',
  pending: 'pending',
}

export function PipelineStepperCompact({ steps }: { steps: StepperStep[] }) {
  const t = useT()
  return (
    <div className="overflow-x-auto" data-testid="bizdev-pipeline-stepper-compact">
      <StepIndicator
        size="sm"
        showNumbers
        steps={steps.map((step) => ({
          id: step.key,
          label: t(`bizdev_agents.stepper.steps.${step.key}`, STEP_FALLBACKS[step.key] ?? step.key),
          status: INDICATOR_STATUS[step.state],
        }))}
      />
    </div>
  )
}

export function PipelineStepper({ steps, compact = false }: { steps: StepperStep[]; compact?: boolean }) {
  const t = useT()
  if (compact) return <PipelineStepperCompact steps={steps} />
  return (
    <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4" data-testid="bizdev-pipeline-stepper">
      {steps.map((step, index) => (
        <li
          key={step.key}
          data-step={step.key}
          data-state={step.state}
          className={cn(
            'flex flex-col gap-1 rounded-md border px-3 py-2',
            step.state === 'current' && 'border-status-info-border bg-status-info-bg',
            step.state === 'blocked' && 'border-status-error-border bg-status-error-bg',
          )}
        >
          <div className="flex items-center gap-2 text-sm font-medium">
            <StepIcon state={step.state} />
            <span>
              {index + 1}. {t(`bizdev_agents.stepper.steps.${step.key}`, STEP_FALLBACKS[step.key] ?? step.key)}
            </span>
          </div>
          {step.actor ? (
            <ActorBadge kind={step.actor.kind} name={step.actor.name} agentId={step.actor.agentId} onBehalfOfName={step.actor.onBehalfOfName} />
          ) : null}
          {step.note ? <p className="text-xs text-muted-foreground">{step.note}</p> : null}
        </li>
      ))}
    </ol>
  )
}
