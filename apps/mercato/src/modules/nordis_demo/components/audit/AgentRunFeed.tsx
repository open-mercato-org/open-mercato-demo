"use client"

import * as React from 'react'
import { Bot, ExternalLink } from 'lucide-react'
import { Button } from '@open-mercato/ui/primitives/button'
import { EmptyState } from '@open-mercato/ui/primitives/empty-state'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import type { NordisTraceSummary } from '../../data/validators'
import { agentLabel, formatElapsed, humanizeKey, toolLabel } from '../labels'
import { NordisStatusBadge } from '../NordisStatusBadge'
import { useNordisFormatters } from '../useNordisFormatters'
import { AgentAvatar, ToolIcon } from './AuditIcons'
import { isTokenLike } from './auditPresentation'

type TraceRun = NordisTraceSummary['runs'][number]

export function ProposedLine({ proposedKey, proposedValue }: { proposedKey: string | null | undefined; proposedValue: string | null | undefined }) {
  const t = useT()
  if (!proposedKey || !proposedValue) return null
  const keyLabel = t(`nordis_demo.claimAudit.proposedKeys.${proposedKey}`, humanizeKey(proposedKey))
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-muted-foreground">{t('nordis_demo.claimAudit.proposedLabel', 'Proposed {what}:', { what: keyLabel.toLowerCase() })}</span>
      {isTokenLike(proposedValue)
        ? <NordisStatusBadge kind="decision" value={proposedValue} />
        : <span className="line-clamp-2 min-w-0">{proposedValue}</span>}
    </div>
  )
}

function RunRow({ run }: { run: TraceRun }) {
  const t = useT()
  const { formatTime } = useNordisFormatters()
  const agent = agentLabel(run.agentId)
  const elapsed = formatElapsed(run.latencyMs)
  const startedAt = formatTime(run.startedAt)
  const live = run.status === 'running' || run.status === 'pending'
  return (
    <li className="flex gap-3 py-4 first:pt-0 last:pb-0" data-testid="nordis-claim-trace-run">
      <AgentAvatar agentId={run.agentId} />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="text-sm font-semibold">{t(agent.key, agent.fallback)}</span>
          <NordisStatusBadge kind="run" value={run.status} live={live} />
          <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            {startedAt ? <span>{startedAt}</span> : null}
            {elapsed ? <span>{t('nordis_demo.claimAudit.elapsed', 'took {elapsed}', { elapsed })}</span> : null}
            {run.tokens !== null ? <span>{t('nordis_demo.claimAudit.tokens', '{tokens} tokens', { tokens: run.tokens })}</span> : null}
          </span>
          <Button asChild variant="ghost" size="sm" className="ml-auto">
            <a href={run.href}>
              <ExternalLink className="size-3.5" aria-hidden />
              {t('nordis_demo.claimAudit.openTrace', 'Open trace')}
            </a>
          </Button>
        </div>
        {run.checked.length > 0 ? (
          <ul className="flex flex-col gap-1.5" data-testid="nordis-claim-trace-tools">
            {run.checked.map((tool) => {
              const label = toolLabel(tool)
              return (
                <li key={tool} className="flex items-center gap-2 text-sm">
                  <span data-nordis-chamfer="sm" className="flex size-6 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
                    <ToolIcon tool={tool} />
                  </span>
                  <span>{t(label.key, label.fallback)}</span>
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{t('nordis_demo.claimAudit.checkedNothing', 'Used no tools.')}</p>
        )}
        <ProposedLine proposedKey={run.proposedKey} proposedValue={run.proposedValue} />
      </div>
    </li>
  )
}

export function AgentRunFeed({ runs }: { runs: NordisTraceSummary['runs'] }) {
  const t = useT()
  if (runs.length === 0) {
    return (
      <EmptyState
        size="sm"
        variant="subtle"
        icon={<Bot className="size-5" aria-hidden />}
        title={t('nordis_demo.claimAudit.noRuns', 'No agent runs yet.')}
        description={t('nordis_demo.claimAudit.noRunsHint', 'Agent runs appear here as soon as the claim enters the process.')}
      />
    )
  }
  return (
    <ul className="flex flex-col divide-y divide-border">
      {runs.map((run) => <RunRow key={run.runId} run={run} />)}
    </ul>
  )
}
