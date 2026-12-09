"use client"

import * as React from 'react'
import { ArrowRight, CheckCheck, Loader2, MessageSquarePlus, Play, Send, ThumbsUp, UserPlus } from 'lucide-react'
import { useT, type TranslateFn } from '@open-mercato/shared/lib/i18n/context'
import { Button } from '@open-mercato/ui/primitives/button'
import type { CompanyActionKind } from '../lib/primaryAction'

const ACTION_FALLBACKS: Record<CompanyActionKind, string> = {
  approve_draft: 'Approve draft',
  log_sent: 'Log as sent',
  resolve_connection: 'Log connection outcome',
  follow_up: 'Follow up',
  resume: 'Resume outreach',
  next_step: 'Open outreach',
  confirm_facts: 'Confirm facts',
  await_research: 'Researching…',
}

const ACTION_ICONS: Record<CompanyActionKind, React.ComponentType<{ className?: string }>> = {
  approve_draft: ThumbsUp,
  log_sent: Send,
  resolve_connection: UserPlus,
  follow_up: MessageSquarePlus,
  resume: Play,
  next_step: ArrowRight,
  confirm_facts: CheckCheck,
  await_research: Loader2,
}

export function primaryActionLabel(
  t: TranslateFn,
  kind: CompanyActionKind,
  nextAction?: string | null,
  introName?: string | null,
): string {
  if (kind === 'next_step' && nextAction && nextAction !== 'none') {
    if (nextAction === 'ask_for_intro' && introName) {
      return t('prospects.nextAction.ask_for_intro_named', 'Ask {name} for an intro', { name: introName })
    }
    return t(`prospects.nextAction.${nextAction}`, nextAction)
  }
  return t(`prospects.primaryAction.${kind}`, ACTION_FALLBACKS[kind])
}

type PrimaryActionButtonProps = {
  kind: CompanyActionKind
  nextAction?: string | null
  introName?: string | null
  size?: 'sm' | 'default'
  emphasis?: 'primary' | 'secondary'
  appearance?: 'button' | 'link'
  onClick?: () => void
}

export function PrimaryActionButton({ kind, nextAction, introName, size = 'sm', emphasis, appearance = 'button', onClick }: PrimaryActionButtonProps) {
  const t = useT()
  const Icon = ACTION_ICONS[kind]
  const urgent = kind !== 'next_step' && kind !== 'await_research'
  const link = appearance === 'link'
  const variant = link ? 'ghost' : (emphasis ?? (urgent ? 'primary' : 'secondary')) === 'primary' ? 'default' : 'outline'
  const linkClass = urgent ? '-ml-2.5 font-semibold text-primary hover:text-primary' : '-ml-2.5 text-foreground'
  return (
    <Button
      type="button"
      size={size}
      variant={variant}
      className={link ? linkClass : undefined}
      disabled={kind === 'await_research'}
      onClick={(event) => {
        event.stopPropagation()
        onClick?.()
      }}
      data-testid={`prospects-primary-action-${kind}`}
    >
      <Icon className={kind === 'await_research' ? 'size-4 animate-spin' : 'size-4'} aria-hidden />
      {primaryActionLabel(t, kind, nextAction, introName)}
    </Button>
  )
}
