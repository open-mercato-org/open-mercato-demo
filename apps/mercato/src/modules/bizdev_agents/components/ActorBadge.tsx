"use client"

import * as React from 'react'
import { Bot, User } from 'lucide-react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { StatusBadge } from '@open-mercato/ui/primitives/status-badge'

export function shortAgentName(agentId: string | null): string | null {
  if (!agentId) return null
  const parts = agentId.split('.')
  return parts[parts.length - 1] || agentId
}

export function ActorBadge({
  kind,
  name,
  agentId,
  onBehalfOfName,
}: {
  kind: 'agent' | 'person' | 'system'
  name: string | null
  agentId: string | null
  onBehalfOfName: string | null
}) {
  const t = useT()
  if (kind === 'agent') {
    return (
      <span className="inline-flex flex-wrap items-center gap-1" data-testid="bizdev-actor-agent">
        <StatusBadge variant="info">
          <Bot className="mr-1 inline h-3 w-3" aria-hidden />
          {t('bizdev_agents.history.agent', 'Agent {agent}', { agent: shortAgentName(agentId) ?? name ?? '' })}
        </StatusBadge>
        {onBehalfOfName ? (
          <span className="text-xs text-muted-foreground">
            {t('bizdev_agents.history.onBehalfOf', 'on behalf of {name}', { name: onBehalfOfName })}
          </span>
        ) : null}
      </span>
    )
  }
  if (kind === 'person') {
    return (
      <span data-testid="bizdev-actor-person">
        <StatusBadge variant="neutral">
          <User className="mr-1 inline h-3 w-3" aria-hidden />
          {name ?? t('bizdev_agents.history.person', 'Person')}
        </StatusBadge>
      </span>
    )
  }
  return <StatusBadge variant="neutral">{t('bizdev_agents.history.system', 'System')}</StatusBadge>
}
