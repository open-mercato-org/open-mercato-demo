"use client"

import * as React from 'react'
import { CalendarClock, FileText, FlaskConical, Lock, UserRound } from 'lucide-react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@open-mercato/ui/primitives/tabs'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import type { LotQualityActions } from '../../data/validators'
import { countryFlag } from '../../lib/flags'
import { SelenaStatusBadge } from '../SelenaStatusBadge'
import { useSelenaFormatters } from '../useSelenaFormatters'
import { roleLabel } from './lotAlertUi'

type DecisionValue = 'approve' | 'reject' | undefined

function decisionBadgeValue(value: DecisionValue): string {
  if (value === 'approve') return 'approved'
  if (value === 'reject') return 'rejected'
  return 'pending'
}

type ProposalCardProps = {
  testId: string
  icon: React.ReactNode
  title: string
  subtitle?: string
  decision: DecisionValue
  children: React.ReactNode
}

function ProposalCard({ testId, icon, title, subtitle, decision, children }: ProposalCardProps) {
  return (
    <article className="flex flex-col gap-3 rounded-lg border border-border bg-background p-4" data-testid={testId} data-decision={decision ?? 'pending'}>
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2.5">
          <span data-selena-chamfer="sm" className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-foreground">{icon}</span>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold leading-6">{title}</h3>
            {subtitle ? <p className="text-xs text-muted-foreground">{subtitle}</p> : null}
          </div>
        </div>
        <SelenaStatusBadge kind="decision" value={decisionBadgeValue(decision)} />
      </header>
      <div className="flex flex-col gap-3 text-sm">{children}</div>
    </article>
  )
}

type LotAlertProposalsProps = {
  actions: LotQualityActions
  decisions: Record<string, 'approve' | 'reject'> | null
}

export function LotAlertProposals({ actions, decisions }: LotAlertProposalsProps) {
  const t = useT()
  const { formatDate } = useSelenaFormatters()
  const { lotBlock, qualitySummary, labTask } = actions
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">{actions.rationale}</p>
      <div className="grid gap-4 lg:grid-cols-3">
        <ProposalCard
          testId="selena-lot-alert-block"
          icon={<Lock className="size-4" aria-hidden />}
          title={t('selena_demo.lotAlert.actions.block', 'Lot block proposal')}
          subtitle={t('selena_demo.lotAlert.proposals.blockSubtitle', 'Put lot {lot} on hold in every warehouse', { lot: lotBlock.lotNumber })}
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
                      {t('selena_demo.lotAlert.proposals.quantity', '{qty} pcs', { qty: location.quantity })}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </ProposalCard>
        <ProposalCard
          testId="selena-lot-alert-quality-summary"
          icon={<FileText className="size-4" aria-hidden />}
          title={t('selena_demo.lotAlert.actions.summary', 'Quality summary (PL/EN)')}
          subtitle={t('selena_demo.lotAlert.proposals.summarySubtitle', 'Added to every linked claim')}
          decision={decisions?.qualitySummary}
        >
          <Tabs defaultValue="pl" variant="underline">
            <TabsList aria-label={t('selena_demo.lotAlert.proposals.language', 'Language')}>
              <TabsTrigger value="pl" leading={<span aria-hidden>{countryFlag('PL')}</span>}>
                {t('selena_demo.lotAlert.proposals.polish', 'Polish')}
              </TabsTrigger>
              <TabsTrigger value="en" leading={<span aria-hidden>{countryFlag('GB')}</span>}>
                {t('selena_demo.lotAlert.proposals.english', 'English')}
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
          testId="selena-lot-alert-lab"
          icon={<FlaskConical className="size-4" aria-hidden />}
          title={t('selena_demo.lotAlert.actions.lab', 'Lab analysis task')}
          subtitle={labTask.title}
          decision={decisions?.labTask}
        >
          <p className="whitespace-pre-line">{labTask.description}</p>
          <dl className="grid grid-cols-2 gap-3 rounded-md bg-muted/40 p-3 text-xs">
            <div className="space-y-0.5">
              <dt className="flex items-center gap-1 text-muted-foreground">
                <UserRound className="size-3.5" aria-hidden />
                {t('selena_demo.lotAlert.proposals.assignee', 'Assigned to')}
              </dt>
              <dd className="text-sm font-medium">{roleLabel(t, labTask.assigneeRole)}</dd>
            </div>
            <div className="space-y-0.5">
              <dt className="flex items-center gap-1 text-muted-foreground">
                <CalendarClock className="size-3.5" aria-hidden />
                {t('selena_demo.lotAlert.proposals.due', 'Due')}
              </dt>
              <dd className="text-sm font-medium">{formatDate(labTask.dueDate) ?? labTask.dueDate}</dd>
            </div>
          </dl>
        </ProposalCard>
      </div>
    </div>
  )
}
