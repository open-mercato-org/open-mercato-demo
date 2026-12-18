"use client"

import * as React from 'react'
import {
  Bell,
  Calculator,
  Circle,
  Clock,
  FileText,
  GitBranch,
  Inbox,
  MailOpen,
  MessageCircle,
  PencilLine,
  Send,
  Sparkles,
  SquareKanban,
  Timer,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '@open-mercato/shared/lib/utils'
import { INTEGRATION_APPS, safeIntegrationIcon } from '../lib/integrationsCatalog'

const LUCIDE_ICONS: Record<string, LucideIcon> = {
  bell: Bell,
  calculator: Calculator,
  clock: Clock,
  'file-text': FileText,
  'git-branch': GitBranch,
  inbox: Inbox,
  'mail-open': MailOpen,
  'message-circle': MessageCircle,
  'pencil-line': PencilLine,
  send: Send,
  sparkles: Sparkles,
  'square-kanban': SquareKanban,
  timer: Timer,
}

export function AppLogo({ appId, className }: { appId: string; className?: string }) {
  const app = INTEGRATION_APPS.find((entry) => entry.id === appId)
  const src = app ? safeIntegrationIcon(app) : null
  if (!src) return <Circle className={cn('size-5 text-muted-foreground', className)} aria-hidden="true" />
  return <img src={src} alt="" aria-hidden="true" className={cn('size-5 object-contain', className)} draggable={false} />
}

export function StepIcon({ name, className }: { name: string; className?: string }) {
  if (name.startsWith('@')) {
    return (
      <span className={cn('inline-flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-background', className)}>
        <AppLogo appId={name.slice(1)} className="size-4" />
      </span>
    )
  }
  const Icon = LUCIDE_ICONS[name] ?? Circle
  return (
    <span className={cn('inline-flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-background', className)}>
      <Icon className="size-4" aria-hidden="true" />
    </span>
  )
}
