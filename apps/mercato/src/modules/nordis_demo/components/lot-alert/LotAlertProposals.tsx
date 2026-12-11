"use client"

import * as React from 'react'
import { CalendarClock, Check, FileText, FlaskConical, Lock, UserRound, X } from 'lucide-react'
import { Button } from '@open-mercato/ui/primitives/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@open-mercato/ui/primitives/tabs'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import type { LotAlertDecisionKey, LotQualityActions } from '../../data/validators'
import { countryFlag } from '../../lib/flags'
import { NordisStatusBadge } from '../NordisStatusBadge'
import { useNordisFormatters } from '../useNordisFormatters'
import { roleLabel } from './lotAlertUi'

type DecisionValue = 'approve' | 'reject' | undefined

import type { LotAlertDecisionDraft } from '../../lib/lotAlertDecision'

export type { LotAlertDecisionDraft }

export type LotAlertDecisionControl = {
  draft: LotAlertDecisionDraft
  onChange: (key: LotAlertDecisionKey, verdict: 'approve' | 'reject') => void
  disabled: boolean
}

function DecisionChoice({ decisionKey, title, control }: { decisionKey: LotAlertDecisionKey; title: string; control: LotAlertDecisionControl }) {
  const t = useT()
  const value = control.draft[decisionKey]
  return (
    <div
      role="group"
      aria-label={t('nordis_demo.lotAlert.decide.choiceLabel', 'Decision on {title}', { title })}
      className="grid grid-cols-2 gap-2 border-t border-border pt-3"
      data-testid={`nordis-lot-alert-choice-${decisionKey}`}
    >
      <Button
        type="button"
        size="sm"
        variant="outline"
        aria-pressed={value === 'approve'}
        disabled={control.disabled}
        className={value === 'approve' ? 'border-status-success-border bg-status-success-bg text-status-success-text hover:bg-status-success-bg' : undefined}
        onClick={() => control.onChange(decisionKey, 'approve')}
        data-testid={`nordis-lot-alert-approve-${decisionKey}`}
      >
        <Check className="size-4" aria-hidden />
        {t('nordis_demo.lotAlert.decide.approve', 'Approve')}
      </Button>
      <Button
        type="button"
        size="sm"
        variant="outline"
        aria-pressed={value === 'reject'}
        disabled={control.disabled}
        className={value === 'reject' ? 'border-status-error-border bg-status-error-bg text-status-error-text hover:bg-status-error-bg' : undefined}
        onClick={() => control.onChange(decisionKey, 'reject')}
        data-testid={`nordis-lot-alert-reject-${decisionKey}`}
      >
        <X className="size-4" aria-hidden />
        {t('nordis_demo.lotAlert.decide.reject', 'Reject')}
      </Button>
    </div>
  )
}

function decisionBadgeValue(value: DecisionValue): string {
  if (value === 'approve') return 'approved'
  if (value === 'reject') return 'rejected'
  return 'pending'
}

type ProposalCardProps = {
  testId: string
  decisionKey: LotAlertDecisionKey
  control?: LotAlertDecisionControl
  icon: React.ReactNode
  title: string
  subtitle?: string
  decision: DecisionValue
  children: React.ReactNode
}

function ProposalCard({ testId, decisionKey, control, icon, title, subtitle, decision, children }: ProposalCardProps) {
  const shown = control ? control.draft[decisionKey] : decision
  return (
    <article className="flex flex-col gap-3 rounded-lg border border-border bg-background p-4" data-testid={testId} data-decision={shown ?? 'pending'}>
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2.5">
          <span data-nordis-chamfer="sm" className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-foreground">{icon}</span>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold leading-6">{title}</h3>
            {subtitle ? <p className="text-xs text-muted-foreground">{subtitle}</p> : null}
          </div>
        </div>
        <NordisStatusBadge kind="decision" value={decisionBadgeValue(shown)} />
      </header>
      <div className="flex flex-1 flex-col gap-3 text-sm">{children}</div>
      {control ? <DecisionChoice decisionKey={decisionKey} title={title} control={control} /> : null}
    </article>
  )
}

type LotAlertProposalsProps = {
  actions: LotQualityActions
  decisions: Record<string, 'approve' | 'reject'> | null
  control?: LotAlertDecisionControl
}

export function LotAlertProposals({ actions, decisions, control }: LotAlertProposalsProps) {
  const t = useT()
  const { formatDate } = useNordisFormatters()
  const { lotBlock, qualitySummary, labTask } = actions
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">{actions.rationale}</p>
      <div className="grid gap-4 lg:grid-cols-3">
        <ProposalCard
          testId="nordis-lot-alert-block"
          decisionKey="lotBlock"
          control={control}
          icon={<Lock className="size-4" aria-hidden />}
          title={t('nordis_demo.lotAlert.actions.block', 'Lot block proposal')}
          subtitle={t('nordis_demo.lotAlert.proposals.blockSubtitle', 'Put lot {lot} on hold in every warehouse', { lot: lotBlock.lotNumber })}
          decision={decisions?.lotBlock}
        >
          <p>{lotBlock.reason}</p>
          {lotBlock.locations.length > 0 ? (
            <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
              {lotBlock.locations.map((location) => (
                <li key={`${location.warehouseCode}-${location.city ?? ''}`} className="flex items-center justify-between gap-2 px-3 py-2">
                  <span className="flex min-w-0 items-center gap-2">
                    {location.country ? <span aria-hidden>{countryFlag(location.country)}</span> : null}
                    <span className="font-mono text-xs">{location.warehouseCode}</span>
                    {location.city ? <span className="truncate text-muted-foreground">{location.city}</span> : null}
                  </span>
                  {location.quantity !== null ? (
                    <span className="tabular-nums text-muted-foreground">
                      {t('nordis_demo.lotAlert.proposals.quantity', '{qty} pcs', { qty: location.quantity })}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </ProposalCard>
        <ProposalCard
          testId="nordis-lot-alert-quality-summary"
          decisionKey="qualitySummary"
          control={control}
          icon={<FileText className="size-4" aria-hidden />}
          title={t('nordis_demo.lotAlert.actions.summary', 'Quality summary (PL/EN)')}
          subtitle={t('nordis_demo.lotAlert.proposals.summarySubtitle', 'Added to every linked claim')}
          decision={decisions?.qualitySummary}
        >
          <Tabs defaultValue="pl" variant="underline">
            <TabsList aria-label={t('nordis_demo.lotAlert.proposals.language', 'Language')}>
              <TabsTrigger value="pl" leading={<span aria-hidden>{countryFlag('PL')}</span>}>
                {t('nordis_demo.lotAlert.proposals.polish', 'Polish')}
              </TabsTrigger>
              <TabsTrigger value="en" leading={<span aria-hidden>{countryFlag('GB')}</span>}>
                {t('nordis_demo.lotAlert.proposals.english', 'English')}
              </TabsTrigger>
            </TabsList>
            <TabsContent value="pl" className="flex flex-col gap-2 pt-3">
              <p className="font-medium">{qualitySummary.titlePl}</p>
              <p className="max-h-64 overflow-y-auto whitespace-pre-line text-muted-foreground">{qualitySummary.summaryPl}</p>
            </TabsContent>
            <TabsContent value="en" className="flex flex-col gap-2 pt-3">
              <p className="font-medium">{qualitySummary.titleEn}</p>
              <p className="max-h-64 overflow-y-auto whitespace-pre-line text-muted-foreground">{qualitySummary.summaryEn}</p>
            </TabsContent>
          </Tabs>
        </ProposalCard>
        <ProposalCard
          testId="nordis-lot-alert-lab"
          decisionKey="labTask"
          control={control}
          icon={<FlaskConical className="size-4" aria-hidden />}
          title={t('nordis_demo.lotAlert.actions.lab', 'Lab analysis task')}
          subtitle={labTask.title}
          decision={decisions?.labTask}
        >
          <p className="whitespace-pre-line">{labTask.description}</p>
          <dl className="grid grid-cols-2 gap-3 rounded-md bg-muted/40 p-3 text-xs">
            <div className="space-y-0.5">
              <dt className="flex items-center gap-1 text-muted-foreground">
                <UserRound className="size-3.5" aria-hidden />
                {t('nordis_demo.lotAlert.proposals.assignee', 'Assigned to')}
              </dt>
              <dd className="text-sm font-medium">{roleLabel(t, labTask.assigneeRole)}</dd>
            </div>
            <div className="space-y-0.5">
              <dt className="flex items-center gap-1 text-muted-foreground">
                <CalendarClock className="size-3.5" aria-hidden />
                {t('nordis_demo.lotAlert.proposals.due', 'Due')}
              </dt>
              <dd className="text-sm font-medium">{formatDate(labTask.dueDate) ?? labTask.dueDate}</dd>
            </div>
          </dl>
        </ProposalCard>
      </div>
    </div>
  )
}
