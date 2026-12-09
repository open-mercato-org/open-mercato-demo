"use client"

import * as React from 'react'
import { Button } from '@open-mercato/ui/primitives/button'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { PROSPECTS_FEATURES } from '../data/constants'
import { DelegateDialog, TakeOverDialog, WarmthDialog } from './ProspectDialogs'
import type { ProspectsAccess } from './useProspectsAccess'
import type { ProspectItem } from './types'

type ProspectManageActionsProps = {
  prospect: ProspectItem
  access: ProspectsAccess
  onChanged: () => void
  className?: string
}

export function ProspectManageActions({ prospect, access, onChanged, className }: ProspectManageActionsProps) {
  const t = useT()
  const [dialog, setDialog] = React.useState<'warmth' | 'take_over' | 'delegate' | null>(null)
  const isOwner = access.userId !== null && prospect.ownerUserId === access.userId
  const canReassign = access.can(PROSPECTS_FEATURES.reassign)
  const canSetWarmth = access.can(PROSPECTS_FEATURES.warmthSet) && (isOwner || canReassign)
  const canTakeOver = !isOwner && (access.can(PROSPECTS_FEATURES.takeOver) || canReassign)
  const canDelegate = access.can(PROSPECTS_FEATURES.delegate) && (isOwner || canReassign)
  const ref = { id: prospect.id, updatedAt: prospect.updatedAt }

  return (
    <>
      {canSetWarmth || canTakeOver || canDelegate ? (
        <div className={`flex flex-wrap gap-2 ${className ?? ''}`}>
          {canSetWarmth ? (
            <Button type="button" size="sm" variant="outline" onClick={() => setDialog('warmth')}>
              {t('prospects.workList.actions.warmth', 'Set warmth')}
            </Button>
          ) : null}
          {canTakeOver ? (
            <Button type="button" size="sm" variant="outline" onClick={() => setDialog('take_over')}>
              {canReassign ? t('prospects.workList.actions.reassign', 'Reassign') : t('prospects.workList.actions.takeOver', 'Take over')}
            </Button>
          ) : null}
          {canDelegate ? (
            <Button type="button" size="sm" variant="outline" onClick={() => setDialog('delegate')}>
              {t('prospects.workList.actions.delegate', 'Delegate')}
            </Button>
          ) : null}
        </div>
      ) : null}
      {dialog === 'warmth' ? (
        <WarmthDialog open prospect={ref} currentLevel={prospect.warmthLevel} onClose={() => setDialog(null)} onDone={onChanged} />
      ) : null}
      {dialog === 'take_over' ? (
        <TakeOverDialog open prospect={ref} canReassign={canReassign} onClose={() => setDialog(null)} onDone={onChanged} />
      ) : null}
      {dialog === 'delegate' ? (
        <DelegateDialog open prospect={ref} currentOperator={prospect.operatorUserId} onClose={() => setDialog(null)} onDone={onChanged} />
      ) : null}
    </>
  )
}
