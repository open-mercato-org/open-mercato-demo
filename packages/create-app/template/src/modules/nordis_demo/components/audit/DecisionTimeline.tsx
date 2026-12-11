"use client"

import * as React from 'react'
import { Bot, ExternalLink, History, Mail, ShieldCheck, Terminal, UserCheck, type LucideIcon } from 'lucide-react'
import { Button } from '@open-mercato/ui/primitives/button'
import { Tag } from '@open-mercato/ui/primitives/tag'
import { EmptyState } from '@open-mercato/ui/primitives/empty-state'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import type { NordisAuditEntry } from '../../data/validators'
import { agentLabel, commandLabel, formatElapsed } from '../labels'
import { NordisStatusBadge } from '../NordisStatusBadge'
import { useNordisFormatters } from '../useNordisFormatters'
import { ProposedLine } from './AgentRunFeed'
import { ToolIcon } from './AuditIcons'
import {
  formFieldKeyLabel,
  formFieldValueLabel,
  gateSentence,
  hasTimestamp,
  ruleChip,
  stripRulePrefix,
} from './auditPresentation'

type EntryKind = NordisAuditEntry['kind']

const KIND_ICONS: Record<EntryKind, LucideIcon> = {
  agent_run: Bot,
  gate: ShieldCheck,
  human_decision: UserCheck,
  proposal_disposition: Mail,
  command: Terminal,
}

const KIND_TONES: Record<EntryKind, string> = {
  agent_run: 'border-status-info-border bg-status-info-bg text-status-info-icon',
  gate: 'border-status-warning-border bg-status-warning-bg text-status-warning-icon',
  human_decision: 'border-status-success-border bg-status-success-bg text-status-success-icon',
  proposal_disposition: 'border-border bg-muted text-muted-foreground',
  command: 'border-border bg-card text-muted-foreground',
}

function EntryLink({ href, label }: { href: string; label: string }) {
  return (
    <Button asChild variant="ghost" size="sm">
      <a href={href}>
        <ExternalLink className="size-3.5" aria-hidden />
        {label}
      </a>
    </Button>
  )
}

function ActorLine({ actor }: { actor: string | null }) {
  const t = useT()
  if (!actor) return null
  return <span className="text-xs text-muted-foreground">{t('nordis_demo.claimAudit.byActor', 'by {actor}', { actor })}</span>
}

function AgentRunBody({ entry }: { entry: NordisAuditEntry }) {
  const t = useT()
  const agent = agentLabel(entry.agentId ?? entry.title)
  const elapsed = formatElapsed(entry.durationMs)
  const tools = entry.toolNames ?? []
  const live = entry.status === 'running' || entry.status === 'pending'
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">
          {t('nordis_demo.claimAudit.entry.agentRun', '{agent} worked on the claim', { agent: t(agent.key, agent.fallback) })}
        </span>
        {entry.status ? <NordisStatusBadge kind="run" value={entry.status} live={live} /> : null}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        {elapsed ? <span>{t('nordis_demo.claimAudit.elapsed', 'took {elapsed}', { elapsed })}</span> : null}
        {entry.tokens ? <span>{t('nordis_demo.claimAudit.tokens', '{tokens} tokens', { tokens: entry.tokens })}</span> : null}
        {tools.length > 0 ? (
          <span className="flex items-center gap-1">
            {tools.slice(0, 8).map((tool) => <ToolIcon key={tool} tool={tool} className="size-3" />)}
            <span>{t('nordis_demo.claimAudit.entry.toolCount', '{count} lookups', { count: tools.length })}</span>
          </span>
        ) : null}
      </div>
      <ProposedLine proposedKey={entry.proposedKey} proposedValue={entry.proposedValue} />
    </>
  )
}

function GateBody({ entry }: { entry: NordisAuditEntry }) {
  const t = useT()
  const sentence = gateSentence(entry.gateScope, entry.route)
  const rules = entry.ruleIds ?? []
  return (
    <>
      <span className="text-sm font-medium">{t(sentence.key, sentence.fallback)}</span>
      {rules.length > 0 ? (
        <div className="flex flex-wrap gap-1.5" data-testid="nordis-claim-audit-rules">
          {rules.map((ruleId) => {
            const chip = ruleChip(ruleId)
            const text = stripRulePrefix(t(chip.key, chip.fallback))
            return (
              <Tag key={ruleId} variant="default" shape="square">
                <span className="font-semibold">{chip.code}</span>
                {text !== chip.code ? <span>· {text}</span> : null}
              </Tag>
            )
          })}
        </div>
      ) : null}
    </>
  )
}

function HumanDecisionBody({ entry }: { entry: NordisAuditEntry }) {
  const t = useT()
  const fields = Object.entries(entry.formData ?? {})
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">{entry.taskName ?? t('nordis_demo.claimAudit.entry.task', 'Human review')}</span>
        {entry.taskStatus ? <NordisStatusBadge kind="task" value={entry.taskStatus} /> : null}
      </div>
      {fields.length > 0 ? (
        <dl className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {fields.map(([key, value]) => {
            const keyLabel = formFieldKeyLabel(key)
            const valueLabel = formFieldValueLabel(value)
            return (
              <div key={key} className="flex min-w-0 gap-1">
                <dt className="text-muted-foreground">{t(keyLabel.key, keyLabel.fallback)}:</dt>
                <dd className="min-w-0 font-medium">{valueLabel.key ? t(valueLabel.key, valueLabel.fallback) : valueLabel.fallback}</dd>
              </div>
            )
          })}
        </dl>
      ) : null}
    </>
  )
}

function ProposalBody({ entry }: { entry: NordisAuditEntry }) {
  const t = useT()
  const agent = agentLabel(entry.agentId ?? 'agent')
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">
          {t('nordis_demo.claimAudit.entry.proposal', 'Proposal from {agent}', { agent: t(agent.key, agent.fallback) })}
        </span>
        {entry.disposition ? <NordisStatusBadge kind="decision" value={entry.disposition} /> : null}
      </div>
      {entry.detail ? <p className="text-sm text-muted-foreground">{entry.detail}</p> : null}
    </>
  )
}

function CommandBody({ entry }: { entry: NordisAuditEntry }) {
  const t = useT()
  const commandId = entry.commandId ?? null
  const label = commandId ? commandLabel(commandId) : null
  const title = label ? t(label.key, label.fallback) : t('nordis_demo.claimAudit.entry.command', 'The claim was changed')
  const detail = entry.detail && entry.detail !== commandId && entry.detail !== title ? entry.detail : null
  return (
    <>
      <span className="text-sm font-medium">{title}</span>
      {detail ? <p className="text-sm text-muted-foreground">{detail}</p> : null}
    </>
  )
}

function EntryBody({ entry }: { entry: NordisAuditEntry }) {
  switch (entry.kind) {
    case 'agent_run':
      return <AgentRunBody entry={entry} />
    case 'gate':
      return <GateBody entry={entry} />
    case 'human_decision':
      return <HumanDecisionBody entry={entry} />
    case 'proposal_disposition':
      return <ProposalBody entry={entry} />
    default:
      return <CommandBody entry={entry} />
  }
}

function entryLinkLabel(kind: EntryKind, t: ReturnType<typeof useT>): string {
  if (kind === 'agent_run') return t('nordis_demo.claimAudit.openTrace', 'Open trace')
  if (kind === 'human_decision') return t('nordis_demo.claimAudit.openTask', 'Open task')
  return t('nordis_demo.claimAudit.open', 'Open')
}

export function DecisionTimeline({ entries }: { entries: NordisAuditEntry[] }) {
  const t = useT()
  const { formatDate, formatTime } = useNordisFormatters()
  if (entries.length === 0) {
    return (
      <EmptyState
        size="sm"
        variant="subtle"
        icon={<History className="size-5" aria-hidden />}
        title={t('nordis_demo.claimAudit.noEntries', 'Nothing has happened on this claim yet.')}
        description={t('nordis_demo.claimAudit.noEntriesHint', 'Agent runs, gate checks, human decisions and commands show up here in time order.')}
      />
    )
  }
  let previousDay: string | null = null
  return (
    <ol className="relative flex flex-col" data-testid="nordis-claim-audit-timeline">
      {entries.map((entry, index) => {
        const Icon = KIND_ICONS[entry.kind]
        const timed = hasTimestamp(entry.at)
        const day = timed ? formatDate(entry.at) : null
        const showDay = day !== null && day !== previousDay
        if (day) previousDay = day
        const isLast = index === entries.length - 1
        return (
          <React.Fragment key={`${entry.kind}-${entry.at}-${index}`}>
            {showDay ? (
              <li className="pb-2 pl-11 text-xs font-semibold uppercase tracking-wide text-muted-foreground" aria-hidden>
                {day}
              </li>
            ) : null}
            <li className="relative flex gap-3 pb-5 last:pb-0" data-testid="nordis-claim-audit-entry" data-kind={entry.kind}>
              {!isLast ? <span className="absolute bottom-0 left-4 top-8 w-px bg-border" aria-hidden /> : null}
              <span className={`relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full border ${KIND_TONES[entry.kind]}`} aria-hidden>
                <Icon className="size-4" />
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-1.5 pt-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                  {timed ? <time dateTime={entry.at} className="tabular-nums">{formatTime(entry.at)}</time> : null}
                  {timed ? <span aria-hidden>·</span> : null}
                  <span>{t(`nordis_demo.claimAudit.kinds.${entry.kind}`, entry.kind)}</span>
                  <ActorLine actor={entry.actor} />
                  {entry.href ? <span className="ml-auto"><EntryLink href={entry.href} label={entryLinkLabel(entry.kind, t)} /></span> : null}
                </div>
                <EntryBody entry={entry} />
              </div>
            </li>
          </React.Fragment>
        )
      })}
    </ol>
  )
}
