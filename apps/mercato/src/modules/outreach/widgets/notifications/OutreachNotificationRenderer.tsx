'use client'

import * as React from 'react'
import { AlarmClock, PauseCircle, X, type LucideIcon } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { Button } from '@open-mercato/ui/primitives/button'
import { IconButton } from '@open-mercato/ui/primitives/icon-button'
import { useLocale, useT } from '@open-mercato/shared/lib/i18n/context'
import { formatRelativeTime } from '@open-mercato/shared/lib/time'
import { cn } from '@open-mercato/shared/lib/utils'
import type { NotificationRendererProps } from '@open-mercato/shared/modules/notifications/types'

type OutreachNotificationMeta = {
  Icon: LucideIcon
  titleKey: string
  bodyKey: string
  fallbackTitle: string
  fallbackBody: string
}

const META: Record<string, OutreachNotificationMeta> = {
  'outreach.follow_up_due': {
    Icon: AlarmClock,
    titleKey: 'outreach.notifications.followUpDue.title',
    bodyKey: 'outreach.notifications.followUpDue.body',
    fallbackTitle: 'Follow-up due',
    fallbackBody: '{person} has not replied for 10 days. A follow-up is due.',
  },
  'outreach.on_hold': {
    Icon: PauseCircle,
    titleKey: 'outreach.notifications.onHold.title',
    bodyKey: 'outreach.notifications.onHold.body',
    fallbackTitle: 'Prospect on hold',
    fallbackBody: '{person} did not answer {count} messages. Outreach is on hold.',
  },
}

function resolveHref(notification: NotificationRendererProps['notification']): string {
  if (notification.linkHref && !notification.linkHref.includes('{sourceEntityId}')) return notification.linkHref
  if (notification.sourceEntityId) return `/backend/outreach/prospects/${encodeURIComponent(notification.sourceEntityId)}`
  return '/backend'
}

export function OutreachNotificationRenderer({ notification, onAction, onDismiss, actions = [] }: NotificationRendererProps) {
  const t = useT()
  const locale = useLocale()
  const router = useRouter()
  const [executing, setExecuting] = React.useState(false)
  const meta = META[notification.type] ?? META['outreach.follow_up_due']
  const isUnread = notification.status === 'unread'
  const title = t(notification.titleKey ?? meta.titleKey, meta.fallbackTitle, notification.titleVariables ?? undefined)
  const body = t(notification.bodyKey ?? meta.bodyKey, meta.fallbackBody, notification.bodyVariables ?? undefined)
  const timeAgo = formatRelativeTime(notification.createdAt, { locale }) ?? ''
  const openAction = actions.find((action) => action.id === 'open') ?? actions[0] ?? null

  const handleOpen = async () => {
    if (!openAction || notification.status === 'actioned') {
      router.push(resolveHref(notification))
      return
    }
    setExecuting(true)
    try {
      await onAction(openAction.id)
    } finally {
      setExecuting(false)
    }
  }

  return (
    <div
      className={cn(
        'group relative flex items-start gap-3 rounded-xl border-l-4 border-l-status-warning-border p-3 transition-colors hover:bg-muted/40',
        isUnread && 'bg-status-warning-bg',
      )}
      data-testid="outreach-notification"
    >
      <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-status-warning-bg">
        <meta.Icon className="size-5 text-status-warning-icon" aria-hidden="true" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="truncate text-sm font-medium text-foreground">{title}</p>
        <p className="text-xs text-muted-foreground">{body}</p>
        {timeAgo ? <span className="text-xs text-muted-foreground">{timeAgo}</span> : null}
        <div className="mt-1 flex gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => void handleOpen()} disabled={executing}>
            {t('outreach.notifications.actions.open', 'Open outreach')}
          </Button>
        </div>
      </div>
      <IconButton
        type="button"
        variant="ghost"
        size="sm"
        aria-label={t('outreach.notifications.actions.dismiss', 'Dismiss')}
        onClick={() => void onDismiss()}
      >
        <X className="size-4" aria-hidden="true" />
      </IconButton>
    </div>
  )
}

export default OutreachNotificationRenderer
