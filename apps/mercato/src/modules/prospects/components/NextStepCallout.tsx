"use client"

import * as React from 'react'
import { Sparkles } from 'lucide-react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import type { CompanyActionKind } from '../lib/primaryAction'
import { PrimaryActionButton } from './PrimaryActionButton'

const DESCRIPTION_FALLBACKS: Record<CompanyActionKind, string> = {
  approve_draft: 'The agent drafted a message for {name}. Review and approve it, then send it yourself.',
  log_sent: 'The draft for {name} is approved. Send it and log the touch.',
  resolve_connection: 'A connection request to {name} is pending. Log the outcome when you know it.',
  follow_up: 'A follow-up with {name} is due.',
  resume: 'Outreach to {name} is on hold after unanswered messages.',
  next_step: 'Next step with {name}.',
  confirm_facts: '{count} research facts are waiting for your confirmation before they can be used in drafts.',
  await_research: 'The research agent is working on this company. Facts, seats and scores appear here as they land.',
}

type NextStepCalloutProps = {
  kind: CompanyActionKind
  personName: string | null
  pendingFactCount: number
  nextAction?: string | null
  introName?: string | null
  onAction: () => void
}

export function NextStepCallout({ kind, personName, pendingFactCount, nextAction, introName, onAction }: NextStepCalloutProps) {
  const t = useT()
  const name = personName ?? t('prospects.companyDetail.contact', 'Contact')
  const description =
    kind === 'next_step' && !personName
      ? t('prospects.companyDetail.noProspects', 'Add a seat to create a prospect.')
      : t(`prospects.nextStep.description.${kind}`, DESCRIPTION_FALLBACKS[kind], { name, count: pendingFactCount })
  return (
    <div
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-status-info-border bg-status-info-bg px-4 py-3"
      data-testid="prospects-next-step"
      data-kind={kind}
    >
      <div className="flex min-w-0 items-start gap-3">
        <Sparkles className="mt-0.5 size-5 shrink-0 text-status-info-icon" aria-hidden />
        <div className="min-w-0 space-y-0.5">
          <div className="text-xs font-semibold uppercase tracking-wide text-status-info-text">
            {t('prospects.nextStep.eyebrow', 'Your next step')}
          </div>
          <p className="text-sm text-foreground">{description}</p>
        </div>
      </div>
      {kind === 'next_step' && !personName ? null : (
        <PrimaryActionButton kind={kind} nextAction={nextAction} introName={introName} size="default" emphasis="primary" onClick={onAction} />
      )}
    </div>
  )
}
