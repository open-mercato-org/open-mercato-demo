"use client"

import * as React from 'react'
import Link from 'next/link'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { ActorBadge } from './ActorBadge'
import type { HistoryItem } from './api'

function formatDate(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}

export function PipelineHistoryList({ items }: { items: HistoryItem[] }) {
  const t = useT()
  if (items.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('bizdev_agents.history.empty', 'No pipeline activity yet.')}</p>
  }
  return (
    <ul className="divide-y rounded-md border" data-testid="bizdev-pipeline-history">
      {items.map((item) => (
        <li key={item.id} className="flex flex-wrap items-start justify-between gap-3 px-3 py-2" data-actor-kind={item.actorKind}>
          <div className="flex min-w-0 flex-col gap-1">
            <span className="text-sm font-medium">{item.actionLabel ?? item.commandId}</span>
            <ActorBadge kind={item.actorKind} name={item.actorName} agentId={item.agentId} onBehalfOfName={item.onBehalfOfName} />
          </div>
          <div className="flex flex-col items-end gap-1 text-xs text-muted-foreground">
            <span>{formatDate(item.createdAt)}</span>
            <span className="flex gap-2">
              <Link className="underline" href={`/backend/audit-logs?resourceId=${encodeURIComponent(item.resourceId ?? '')}`}>
                {t('bizdev_agents.history.diff', 'Changes')}
              </Link>
              {item.agentRunId ? (
                <Link className="underline" href={`/backend/traces/${encodeURIComponent(item.agentRunId)}`}>
                  {t('bizdev_agents.history.trace', 'Agent trace')}
                </Link>
              ) : null}
            </span>
          </div>
        </li>
      ))}
    </ul>
  )
}
