"use client"

import * as React from 'react'
import {
  BookOpen,
  Building2,
  Check,
  CircleDashed,
  CloudSun,
  FileText,
  Inbox,
  Languages,
  Link as LinkIcon,
  Loader2,
  Mail,
  MessageSquareText,
  Package,
  Send,
  UserRound,
  X,
} from 'lucide-react'
import { Button } from '@open-mercato/ui/primitives/button'
import { Progress, type ProgressTone } from '@open-mercato/ui/primitives/progress'
import { StatusBadge, type StatusBadgeVariant } from '@open-mercato/ui/primitives/status-badge'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import type { ClaimEvidenceSource, ClaimInsightResponse, ClaimReplyEdit, GateRuleResult, NordisGateRoute } from '../../../data/validators'
import { ReplyEditToggle, ReplyEditor, draftFromReply, draftToEdit, isDraftChanged, isDraftValid, type ReplyDraft } from './ReplyEditor'
import { NordisStatusBadge } from '../../../components/NordisStatusBadge'
import { ruleCode } from '../../../components/labels'
import {
  EVIDENCE_GROUPS,
  buildEvidenceRows,
  displaySourceRef,
  findRowSource,
  firedRuleLabelKey,
  formatMoney,
  humanizeMissingItem,
  isNavigableSourceRef,
  milestoneStates,
  ruleEffectVariant,
  stripRuleCodePrefix,
  type MilestoneState,
} from './helpers'

type IconComponent = React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>

const SOURCE_ICONS: Record<string, IconComponent> = {
  invoice: FileText,
  lot: Package,
  datasheet: BookOpen,
  product: BookOpen,
  weather: CloudSun,
  weather_mock: CloudSun,
  crm: Building2,
  customer: Building2,
  email: Mail,
}

const ROUTE_VARIANT: Record<NordisGateRoute, StatusBadgeVariant> = {
  blocked: 'error',
  quality_manager: 'warning',
  advisor: 'warning',
  auto: 'success',
}

const MILESTONE_TONE: Record<MilestoneState, { box: string; icon: string; label: string }> = {
  reached: { box: 'border-status-success-border bg-status-success-bg', icon: 'text-status-success-icon', label: 'text-foreground' },
  current: { box: 'border-status-info-border bg-status-info-bg', icon: 'text-status-info-icon', label: 'text-status-info-text font-semibold' },
  waiting: { box: 'border-status-warning-border bg-status-warning-bg', icon: 'text-status-warning-icon', label: 'text-status-warning-text font-semibold' },
  pending: { box: 'border-border bg-muted', icon: 'text-muted-foreground', label: 'text-muted-foreground' },
  failed: { box: 'border-status-error-border bg-status-error-bg', icon: 'text-status-error-icon', label: 'text-status-error-text font-semibold' },
}

function MilestoneIcon({ state, className }: { state: MilestoneState; className: string }) {
  if (state === 'reached') return <Check className={className} aria-hidden />
  if (state === 'current') return <Loader2 className={`${className} animate-spin`} aria-hidden />
  if (state === 'waiting') return <UserRound className={className} aria-hidden />
  if (state === 'failed') return <X className={className} aria-hidden />
  return <CircleDashed className={className} aria-hidden />
}

export function SectionTitle({ children, aside, icon }: { children: React.ReactNode; aside?: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {icon}
        {children}
      </h3>
      {aside}
    </div>
  )
}

function stepShape(index: number, total: number): 'first' | 'middle' | 'last' {
  if (index === 0) return 'first'
  return index === total - 1 ? 'last' : 'middle'
}

export function MilestoneStepper({ insight }: { insight: ClaimInsightResponse }) {
  const t = useT()
  const states = milestoneStates(insight)
  return (
    <ol className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6" data-testid="nordis-claim-milestones" data-nordis-steps>
      {insight.milestones.map((milestone, index) => {
        const state = states[index] ?? 'pending'
        const tone = MILESTONE_TONE[state]
        return (
          <li key={milestone.key} data-state={state} data-nordis-step={stepShape(index, insight.milestones.length)} className={`flex items-center gap-2 rounded-lg border px-3 py-2 ${tone.box}`}>
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-background">
              <MilestoneIcon state={state} className={`size-4 ${tone.icon}`} />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-xs text-muted-foreground">
                {state === 'waiting'
                  ? t('nordis_demo.claimInsight.milestones.waitingCaption', '{index} · Waiting for a person', { index: index + 1 })
                  : state === 'current'
                    ? t('nordis_demo.claimInsight.milestones.workingCaption', '{index} · Agent at work', { index: index + 1 })
                    : index + 1}
              </span>
              <span className={`block truncate text-sm ${tone.label}`}>{t(`nordis_demo.claimInsight.milestones.${milestone.key}`, milestone.label)}</span>
            </span>
          </li>
        )
      })}
    </ol>
  )
}

function confidenceTone(confidence: number): ProgressTone {
  if (confidence >= 0.75) return 'success'
  if (confidence >= 0.5) return 'warning'
  return 'destructive'
}

export function DecisionCard({ insight }: { insight: ClaimInsightResponse }) {
  const t = useT()
  const decision = insight.decision
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4" data-testid="nordis-claim-decision">
      <SectionTitle>{t('nordis_demo.claimInsight.decision.title', 'Proposed decision')}</SectionTitle>
      {decision ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <NordisStatusBadge kind="decision" value={decision.proposedStatus} />
          </div>
          <Progress
            value={Math.round(decision.confidence * 100)}
            tone={confidenceTone(decision.confidence)}
            size="md"
            showValue
            label={<span className="text-xs text-muted-foreground">{t('nordis_demo.claimInsight.decision.confidence', 'Confidence')}</span>}
          />
          <p className="text-sm leading-relaxed">{decision.rationale}</p>
          <RemedyLine insight={insight} />
        </>
      ) : (
        <p className="text-sm text-muted-foreground">{t('nordis_demo.claimInsight.gate.empty', 'No proposal yet.')}</p>
      )}
    </div>
  )
}

const REMEDY_FALLBACKS: Record<string, string> = {
  none: 'No remedy',
  goodwill_discount: 'Goodwill discount',
  replacement: 'Replacement',
  credit_note: 'Credit note',
}

function RemedyLine({ insight }: { insight: ClaimInsightResponse }) {
  const t = useT()
  const decision = insight.decision
  if (!decision) return null
  const remedy = t(`nordis_demo.claimInsight.remedies.${decision.suggestedRemedy}`, REMEDY_FALLBACKS[decision.suggestedRemedy] ?? decision.suggestedRemedy)
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3 text-sm" data-testid="nordis-claim-remedy">
      <span className="text-xs text-muted-foreground">{t('nordis_demo.claimInsight.remedies.title', 'Suggested remedy')}</span>
      <StatusBadge variant={decision.suggestedRemedy === 'none' ? 'neutral' : 'info'}>{remedy}</StatusBadge>
      {decision.remedyValue ? <span className="font-medium">{formatMoney(decision.remedyValue)}</span> : null}
    </div>
  )
}

function RuleRow({ rule }: { rule: GateRuleResult }) {
  const t = useT()
  const code = ruleCode(rule.ruleId) ?? rule.ruleId
  const label = stripRuleCodePrefix(t(firedRuleLabelKey(rule), rule.reasonCode.replace(/[_.:-]+/g, ' ')))
  return (
    <li className="flex items-start gap-3 text-sm" data-rule={code}>
      <StatusBadge variant={ruleEffectVariant(rule.effect)} className="shrink-0 font-mono">{code}</StatusBadge>
      <span className="pt-0.5">{label}</span>
    </li>
  )
}

export function GatePanel({ insight }: { insight: ClaimInsightResponse }) {
  const t = useT()
  const gate = insight.gate
  const feedback = insight.gateFeedback
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4" data-testid="nordis-claim-gate">
      <SectionTitle
        aside={
          gate ? (
            <StatusBadge variant={ROUTE_VARIANT[gate.route]} dot>
              {t(`nordis_demo.claimInsight.gate.routes.${gate.route}`, gate.route)}
            </StatusBadge>
          ) : null
        }
      >
        {t('nordis_demo.claimInsight.gate.rulesTitle', 'Rule gate')}
      </SectionTitle>
      {gate ? (
        gate.fired.length > 0 ? (
          <ul className="flex flex-col gap-2">
            {gate.fired.map((rule) => (
              <RuleRow key={rule.ruleId} rule={rule} />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{t('nordis_demo.claimInsight.gate.noRules', 'No gate rule fired.')}</p>
        )
      ) : (
        <p className="text-sm text-muted-foreground">{t('nordis_demo.claimInsight.gate.pending', 'The rule gate runs once the decider proposes a decision.')}</p>
      )}
      {feedback && feedback.ruleIds.length > 0 ? (
        <div className="flex flex-col gap-2 rounded-md border border-status-warning-border bg-status-warning-bg p-3">
          <p className="text-sm text-status-warning-text">
            {t('nordis_demo.claimInsight.gate.sentBack', 'The gate sent proposal attempt {attempt} back to the decider because of:', { attempt: feedback.attempt })}
          </p>
          <ul className="flex flex-col gap-1">
            {feedback.ruleIds.map((ruleId) => (
              <li key={ruleId} className="flex items-start gap-2 text-sm">
                <StatusBadge variant="warning" className="shrink-0 font-mono">{ruleCode(ruleId) ?? ruleId}</StatusBadge>
                <span className="pt-0.5">{stripRuleCodePrefix(t(`nordis_demo.gate.rules.${ruleId}`, ruleId))}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}

function SourceChip({ source }: { source: ClaimEvidenceSource }) {
  const t = useT()
  const type = source.type.toLowerCase()
  const Icon = SOURCE_ICONS[type] ?? LinkIcon
  const typeLabel = t(`nordis_demo.claimInsight.sourceTypes.${type}`, source.type)
  const content = (
    <>
      <Icon className="size-3.5 shrink-0" aria-hidden />
      <span className="truncate">{typeLabel}</span>
    </>
  )
  const className = 'inline-flex max-w-full items-center gap-1 rounded-md border border-border bg-muted px-2 py-0.5 text-xs text-muted-foreground'
  if (isNavigableSourceRef(source.ref)) {
    return (
      <a href={source.ref} target="_blank" rel="noreferrer" className={`${className} hover:text-foreground hover:underline`} title={source.ref}>
        {content}
      </a>
    )
  }
  return (
    <span className={className} title={displaySourceRef(source.type, source.ref)}>
      {content}
    </span>
  )
}

export function EvidencePanel({ insight }: { insight: ClaimInsightResponse }) {
  const t = useT()
  const evidence = insight.evidence
  if (!evidence) {
    return (
      <div className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
        <SectionTitle>{t('nordis_demo.claimInsight.evidence.title', 'Evidence')}</SectionTitle>
        <p className="text-sm text-muted-foreground">{t('nordis_demo.claimInsight.evidence.empty', 'Evidence is being collected.')}</p>
      </div>
    )
  }
  const rows = buildEvidenceRows(evidence)
  return (
    <div className="flex flex-col gap-4 rounded-lg border border-border bg-card p-4" data-testid="nordis-claim-evidence">
      <SectionTitle>{t('nordis_demo.claimInsight.evidence.titleResearcher', 'Evidence found by the researcher')}</SectionTitle>
      <div className="grid gap-4 md:grid-cols-3">
        {EVIDENCE_GROUPS.map((group) => {
          const groupRows = rows.filter((row) => row.group === group.key)
          if (groupRows.length === 0) return null
          return (
            <div key={group.key} className="flex h-full flex-col gap-2">
              <span className="text-xs font-medium text-muted-foreground">{t(group.labelKey, group.fallback)}</span>
              <ul className="flex flex-1 flex-col divide-y divide-border rounded-md border border-border">
                {groupRows.map((row) => {
                  const source = findRowSource(row, evidence.sources)
                  return (
                    <li key={row.key} className="flex flex-col gap-1 px-3 py-2" data-evidence={row.key}>
                      <span className="text-xs text-muted-foreground">{t(row.labelKey, row.fallback)}</span>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-medium">{row.value}</span>
                        {source ? <SourceChip source={source} /> : null}
                      </div>
                    </li>
                  )
                })}
              </ul>
            </div>
          )
        })}
      </div>
      {evidence.symptoms.length > 0 ? (
        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium text-muted-foreground">{t('nordis_demo.claimInsight.evidence.symptoms', 'Symptoms')}</span>
          <div className="flex flex-wrap gap-2">
            {evidence.symptoms.map((symptom) => (
              <StatusBadge key={symptom} variant="neutral">{t(`nordis_demo.symptoms.${symptom}`, humanizeCode(symptom))}</StatusBadge>
            ))}
          </div>
        </div>
      ) : null}
      {evidence.missingData.length > 0 ? (
        <div className="flex flex-col gap-2" data-testid="nordis-claim-evidence-missing">
          <span className="text-xs font-medium text-status-warning-text">{t('nordis_demo.claimInsight.evidence.missingTitle', 'Missing information')}</span>
          <div className="flex flex-wrap gap-2">
            {evidence.missingData.map((item) => (
              <StatusBadge key={item} variant="warning" dot>{humanizeMissingItem(item)}</StatusBadge>
            ))}
          </div>
        </div>
      ) : null}
      {evidence.sources.length > 0 ? (
        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium text-muted-foreground">{t('nordis_demo.claimInsight.evidence.sources', 'Sources')}</span>
          <ul className="flex flex-wrap gap-2">
            {evidence.sources.map((source, index) => (
              <li key={`${source.type}-${source.ref}-${index}`} className="max-w-full">
                <SourceChip source={source} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}

const LONG_TEXT_THRESHOLD = 480

export function isLongMessage(...bodies: Array<string | null | undefined>): boolean {
  return bodies.some((body) => (body?.length ?? 0) > LONG_TEXT_THRESHOLD)
}

function MessageCard({
  heading,
  icon,
  subject,
  body,
  testId,
  collapsible,
  expanded,
  onToggle,
}: {
  heading: React.ReactNode
  icon?: React.ReactNode
  subject: string | null
  body: string
  testId?: string
  collapsible: boolean
  expanded: boolean
  onToggle: () => void
}) {
  const t = useT()
  return (
    <div className="flex h-full min-w-0 flex-col gap-2 rounded-lg border border-border bg-muted p-4" data-testid={testId}>
      <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        {icon}
        {heading}
      </span>
      {subject ? <p className="text-sm font-semibold">{subject}</p> : null}
      <p className={`whitespace-pre-line text-sm leading-relaxed ${collapsible && !expanded ? 'line-clamp-6' : ''}`}>{body}</p>
      {collapsible ? (
        <Button type="button" variant="link" size="sm" className="mt-auto h-auto self-start p-0" onClick={onToggle}>
          {expanded ? t('nordis_demo.claimInsight.message.showLess', 'Show less') : t('nordis_demo.claimInsight.message.showMore', 'Show more')}
        </Button>
      ) : null}
    </div>
  )
}

export function EmailPanel({ insight }: { insight: ClaimInsightResponse }) {
  const t = useT()
  const [expanded, setExpanded] = React.useState(false)
  if (!insight.email) return null
  const collapsible = isLongMessage(insight.email.body, insight.translationPl?.body)
  const toggle = () => setExpanded((value) => !value)
  const language = insight.email.language ? ` (${insight.email.language.toUpperCase()})` : ''
  return (
    <div className="flex flex-col gap-3" data-testid="nordis-claim-email">
      <SectionTitle icon={<Mail className="size-4" aria-hidden />}>{t('nordis_demo.claimInsight.email.sectionTitle', 'Customer e-mail')}</SectionTitle>
      <div className="grid gap-3 md:grid-cols-2">
        <MessageCard
          heading={`${t('nordis_demo.claimInsight.email.original', 'Original e-mail')}${language}`}
          icon={<Inbox className="size-3.5" aria-hidden />}
          subject={insight.email.subject}
          body={insight.email.body}
          collapsible={collapsible}
          expanded={expanded}
          onToggle={toggle}
        />
        {insight.translationPl ? (
          <MessageCard
            heading={t('nordis_demo.claimInsight.email.translation', 'Polish translation')}
            icon={<Languages className="size-3.5" aria-hidden />}
            subject={insight.translationPl.subject}
            body={insight.translationPl.body}
            collapsible={collapsible}
            expanded={expanded}
            onToggle={toggle}
          />
        ) : null}
      </div>
    </div>
  )
}

const REPLY_STATUS_VARIANT: Record<'pending' | 'approved' | 'rejected', StatusBadgeVariant> = {
  pending: 'warning',
  approved: 'success',
  rejected: 'error',
}

export function ReplyPanel({
  insight,
  sectionId,
  editable = false,
  renderActions,
}: {
  insight: ClaimInsightResponse
  sectionId?: string
  editable?: boolean
  renderActions?: (edit: ClaimReplyEdit | null, blocked: boolean) => React.ReactNode
}) {
  const t = useT()
  const reply = insight.reply ?? null
  const draftKey = insight.replyProposalId ?? null
  const [editing, setEditing] = React.useState(false)
  const [draft, setDraft] = React.useState<ReplyDraft | null>(reply ? draftFromReply(reply) : null)
  const [draftFor, setDraftFor] = React.useState<string | null>(draftKey)
  const [expanded, setExpanded] = React.useState(false)
  if (draftFor !== draftKey) {
    setDraftFor(draftKey)
    setDraft(reply ? draftFromReply(reply) : null)
    setEditing(false)
  }
  if (!reply) return null
  const language = reply.language ? ` (${reply.language.toUpperCase()})` : ''
  const currentDraft = draft ?? draftFromReply(reply)
  const changed = editable && isDraftChanged(currentDraft, reply)
  const edit = changed && isDraftValid(currentDraft) ? draftToEdit(currentDraft) : null
  const blocked = changed && !isDraftValid(currentDraft)
  const shownCustomer = changed ? currentDraft.customer : { subject: reply.subject, body: reply.body }
  const shownPl = changed ? currentDraft.pl : reply.translationPl
  const collapsible = isLongMessage(shownCustomer.body, shownPl.body)
  const toggle = () => setExpanded((value) => !value)
  return (
    <div id={sectionId} className="flex scroll-mt-20 flex-col gap-3" data-testid="nordis-claim-reply">
      <SectionTitle
        icon={<MessageSquareText className="size-4" aria-hidden />}
        aside={
          <div className="flex flex-wrap items-center gap-2">
            {changed ? (
              <StatusBadge variant="info" dot>
                {t('nordis_demo.claimInsight.reply.edit.badge', 'Edited by you')}
              </StatusBadge>
            ) : null}
            {insight.replyStatus ? (
              <StatusBadge variant={REPLY_STATUS_VARIANT[insight.replyStatus]} dot>
                {t(`nordis_demo.claimInsight.reply.status.${insight.replyStatus}`, insight.replyStatus)}
              </StatusBadge>
            ) : null}
            {editable ? <ReplyEditToggle editing={editing} onToggle={() => setEditing((value) => !value)} /> : null}
          </div>
        }
      >
        {t('nordis_demo.claimInsight.reply.draftTitle', 'Drafted customer reply')}
      </SectionTitle>
      {editable && editing ? (
        <ReplyEditor
          claimId={insight.claimId}
          language={reply.language}
          draft={currentDraft}
          onDraftChange={setDraft}
          onReset={() => setDraft(draftFromReply(reply))}
          changed={changed}
        />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          <MessageCard
            heading={`${t('nordis_demo.claimInsight.reply.title', 'Customer reply')}${language}`}
            icon={<Send className="size-3.5" aria-hidden />}
            subject={shownCustomer.subject}
            body={shownCustomer.body}
            collapsible={collapsible}
            expanded={expanded}
            onToggle={toggle}
          />
          <MessageCard
            heading={t('nordis_demo.claimInsight.email.translation', 'Polish translation')}
            icon={<Languages className="size-3.5" aria-hidden />}
            subject={shownPl.subject}
            body={shownPl.body}
            collapsible={collapsible}
            expanded={expanded}
            onToggle={toggle}
          />
        </div>
      )}
      {reply.attachments.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">{t('nordis_demo.claimInsight.reply.attachments', 'Attachments')}</span>
          {reply.attachments.map((attachment) => (
            <span key={attachment} className="inline-flex items-center gap-1 rounded-md border border-border bg-muted px-2 py-0.5 text-xs text-muted-foreground">
              <FileText className="size-3.5" aria-hidden />
              {attachment}
            </span>
          ))}
        </div>
      ) : null}
      {renderActions ? renderActions(edit, blocked) : null}
    </div>
  )
}

function humanizeCode(code: string): string {
  const text = code.split(/[_.-]+/).filter(Boolean).join(' ')
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : code
}
