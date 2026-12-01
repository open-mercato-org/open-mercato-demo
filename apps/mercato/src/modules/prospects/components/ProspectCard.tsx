"use client"

import * as React from 'react'
import { Button } from '@open-mercato/ui/primitives/button'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { PROSPECTS_FEATURES } from '../data/constants'
import { OutreachStateChip } from './badges'
import { DelegateDialog, TakeOverDialog, WarmthDialog } from './ProspectDialogs'
import { ScoreCard } from './ScoreCard'
import type { ProspectsAccess } from './useProspectsAccess'
import type { ProspectItem, TeamMember } from './types'

type ProspectCardProps = {
  prospect: ProspectItem
  access: ProspectsAccess
  team: TeamMember[]
  strategyName: string | null
  title?: React.ReactNode
  onChanged: () => void
}

export function ProspectCard({ prospect, access, team, strategyName, title, onChanged }: ProspectCardProps) {
  const t = useT()
  const [dialog, setDialog] = React.useState<'warmth' | 'take_over' | 'delegate' | null>(null)
  const names = React.useMemo(() => new Map(team.map((member) => [member.id, member.name || member.email || member.id])), [team])
  const isOwner = access.userId !== null && prospect.ownerUserId === access.userId
  const canReassign = access.can(PROSPECTS_FEATURES.reassign)
  const bestConnection = prospect.breakdown?.bestConnection ?? null
  const ref = { id: prospect.id, updatedAt: prospect.updatedAt }

  return (
    <section className="space-y-3 rounded-lg border border-border p-4" data-testid={`prospect-card-${prospect.id}`}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          {title ? <div className="font-medium">{title}</div> : null}
          <p className="text-sm text-muted-foreground">
            {strategyName ?? t('prospects.card.unknownStrategy', 'Strategy')}
            {' · '}
            {t('prospects.card.owner', 'Owner: {name}', {
              name: prospect.ownerUserId ? names.get(prospect.ownerUserId) ?? prospect.ownerUserId : t('prospects.card.noOwner', 'none'),
            })}
            {prospect.operatorUserId
              ? ` · ${t('prospects.card.operator', 'Operator: {name}', { name: names.get(prospect.operatorUserId) ?? prospect.operatorUserId })}`
              : ''}
          </p>
          <OutreachStateChip state={prospect.outreachState} />
        </div>
        <div className="flex flex-wrap gap-2">
          {access.can(PROSPECTS_FEATURES.warmthSet) && (isOwner || canReassign) ? (
            <Button type="button" size="sm" variant="outline" onClick={() => setDialog('warmth')}>
              {t('prospects.workList.actions.warmth', 'Set warmth')}
            </Button>
          ) : null}
          {!isOwner && (access.can(PROSPECTS_FEATURES.takeOver) || canReassign) ? (
            <Button type="button" size="sm" variant="outline" onClick={() => setDialog('take_over')}>
              {canReassign ? t('prospects.workList.actions.reassign', 'Reassign') : t('prospects.workList.actions.takeOver', 'Take over')}
            </Button>
          ) : null}
          {access.can(PROSPECTS_FEATURES.delegate) && (isOwner || canReassign) ? (
            <Button type="button" size="sm" variant="outline" onClick={() => setDialog('delegate')}>
              {t('prospects.workList.actions.delegate', 'Delegate')}
            </Button>
          ) : null}
        </div>
      </header>
      <ScoreCard
        fit={prospect.fitScore}
        warmth={prospect.warmthScore}
        timing={prospect.timingScore}
        weighted={prospect.weightedScore}
        band={prospect.band}
        nextAction={prospect.nextAction}
        breakdown={prospect.breakdown}
        introName={prospect.introUserId ? names.get(prospect.introUserId) ?? null : null}
        bestConnectionName={bestConnection ? names.get(bestConnection.userId) ?? null : null}
      />
      {dialog === 'warmth' ? (
        <WarmthDialog open prospect={ref} currentLevel={prospect.warmthLevel} onClose={() => setDialog(null)} onDone={onChanged} />
      ) : null}
      {dialog === 'take_over' ? (
        <TakeOverDialog open prospect={ref} canReassign={canReassign} onClose={() => setDialog(null)} onDone={onChanged} />
      ) : null}
      {dialog === 'delegate' ? (
        <DelegateDialog open prospect={ref} currentOperator={prospect.operatorUserId} onClose={() => setDialog(null)} onDone={onChanged} />
      ) : null}
    </section>
  )
}

export default ProspectCard
