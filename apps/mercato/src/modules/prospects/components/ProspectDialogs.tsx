"use client"

import * as React from 'react'
import { z } from 'zod'
import type { CrudField } from '@open-mercato/ui/backend/CrudForm'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { WARMTH_LEVELS } from '../data/constants'
import { postProspectsAction, loadTeam } from './api'
import { FormDialog } from './FormDialog'
import { useProspectsMutation } from './useProspectsMutation'
import type { TeamMember } from './types'

const DERIVED = 'derived'

type ProspectRef = { id: string; updatedAt: string | null }

type DialogBaseProps = {
  open: boolean
  prospect: ProspectRef
  onClose: () => void
  onDone: () => void
}

type WarmthValues = { warmthLevel: string }

export function WarmthDialog({ open, prospect, currentLevel, onClose, onDone }: DialogBaseProps & { currentLevel: string | null }) {
  const t = useT()
  const mutate = useProspectsMutation('prospects:warmth')
  const fields = React.useMemo<CrudField[]>(
    () => [
      {
        id: 'warmthLevel',
        label: t('prospects.warmth.dialog.level', 'Warmth ladder'),
        type: 'select',
        required: true,
        options: [
          { value: DERIVED, label: t('prospects.warmth.levels.derived', 'Use derived warmth') },
          ...WARMTH_LEVELS.map((level) => ({ value: level, label: t(`prospects.warmth.levels.${level}`, level) })),
        ],
      },
    ],
    [t],
  )
  const schema = React.useMemo(() => z.object({ warmthLevel: z.string().min(1) }) as z.ZodType<WarmthValues>, [])
  const handleSubmit = React.useCallback(
    async (values: WarmthValues) => {
      const payload = { warmthLevel: values.warmthLevel === DERIVED ? null : values.warmthLevel }
      await mutate({
        resourceKind: 'prospects.prospect',
        resourceId: prospect.id,
        payload,
        operation: () => postProspectsAction(`/prospects/${prospect.id}/warmth`, payload, prospect.updatedAt),
      })
      flash(t('prospects.warmth.flash.saved', 'Warmth saved'), 'success')
      onDone()
      onClose()
    },
    [mutate, onClose, onDone, prospect.id, prospect.updatedAt, t],
  )
  return (
    <FormDialog<WarmthValues>
      open={open}
      testId="prospects-warmth-dialog"
      title={t('prospects.warmth.dialog.title', 'Set warmth')}
      description={t('prospects.warmth.dialog.description', 'Your decision overrides the warmth derived from team connections.')}
      fields={fields}
      schema={schema}
      initialValues={{ warmthLevel: currentLevel ?? DERIVED }}
      submitLabel={t('prospects.actions.save', 'Save')}
      onClose={onClose}
      onSubmit={handleSubmit}
    />
  )
}

type TakeOverValues = { reason: string; ownerUserId: string }

export function TakeOverDialog({ open, prospect, canReassign, onClose, onDone }: DialogBaseProps & { canReassign: boolean }) {
  const t = useT()
  const mutate = useProspectsMutation('prospects:take-over')
  const [team, setTeam] = React.useState<TeamMember[]>([])
  React.useEffect(() => {
    if (!open || !canReassign) return
    let cancelled = false
    loadTeam().then((members) => {
      if (!cancelled) setTeam(members)
    })
    return () => {
      cancelled = true
    }
  }, [canReassign, open])
  const fields = React.useMemo<CrudField[]>(() => {
    const list: CrudField[] = [
      {
        id: 'reason',
        label: t('prospects.takeOver.reason', 'Reason'),
        type: 'textarea',
        required: true,
        description: t('prospects.takeOver.reasonHelp', 'Up to 500 characters. Recorded in the audit trail.'),
      },
    ]
    if (canReassign) {
      list.push({
        id: 'ownerUserId',
        label: t('prospects.takeOver.newOwner', 'New owner'),
        type: 'select',
        options: [
          { value: '', label: t('prospects.takeOver.me', 'Me') },
          ...team.map((member) => ({ value: member.id, label: member.name || member.email || member.id })),
        ],
      })
    }
    return list
  }, [canReassign, t, team])
  const schema = React.useMemo(
    () =>
      z.object({
        reason: z.string().trim().min(1, 'prospects.takeOver.reasonRequired').max(500, 'prospects.errors.tooLong'),
        ownerUserId: z.string().optional().default(''),
      }) as unknown as z.ZodType<TakeOverValues>,
    [],
  )
  const handleSubmit = React.useCallback(
    async (values: TakeOverValues) => {
      const payload: Record<string, unknown> = { reason: values.reason.trim() }
      if (values.ownerUserId) payload.ownerUserId = values.ownerUserId
      await mutate({
        resourceKind: 'prospects.prospect',
        resourceId: prospect.id,
        payload,
        operation: () => postProspectsAction(`/prospects/${prospect.id}/take-over`, payload, prospect.updatedAt),
      })
      flash(t('prospects.takeOver.flash.done', 'Ownership changed'), 'success')
      onDone()
      onClose()
    },
    [mutate, onClose, onDone, prospect.id, prospect.updatedAt, t],
  )
  return (
    <FormDialog<TakeOverValues>
      open={open}
      testId="prospects-take-over-dialog"
      title={canReassign ? t('prospects.takeOver.reassignTitle', 'Reassign owner') : t('prospects.takeOver.title', 'Take over')}
      description={t('prospects.takeOver.description', 'Allowed when you know this person better than the current owner.')}
      fields={fields}
      schema={schema}
      initialValues={{ reason: '', ownerUserId: '' }}
      submitLabel={t('prospects.takeOver.submit', 'Take over')}
      onClose={onClose}
      onSubmit={handleSubmit}
    />
  )
}

type DelegateValues = { operatorUserId: string }

export function DelegateDialog({ open, prospect, currentOperator, onClose, onDone }: DialogBaseProps & { currentOperator: string | null }) {
  const t = useT()
  const mutate = useProspectsMutation('prospects:delegate')
  const [team, setTeam] = React.useState<TeamMember[]>([])
  React.useEffect(() => {
    if (!open) return
    let cancelled = false
    loadTeam().then((members) => {
      if (!cancelled) setTeam(members.filter((member) => member.isOperator))
    })
    return () => {
      cancelled = true
    }
  }, [open])
  const fields = React.useMemo<CrudField[]>(
    () => [
      {
        id: 'operatorUserId',
        label: t('prospects.delegate.operator', 'Operator'),
        type: 'select',
        options: [
          { value: '', label: t('prospects.delegate.none', 'No operator') },
          ...team.map((member) => ({ value: member.id, label: member.name || member.email || member.id })),
        ],
      },
    ],
    [t, team],
  )
  const schema = React.useMemo(() => z.object({ operatorUserId: z.string().optional().default('') }) as unknown as z.ZodType<DelegateValues>, [])
  const handleSubmit = React.useCallback(
    async (values: DelegateValues) => {
      const payload = { operatorUserId: values.operatorUserId ? values.operatorUserId : null }
      await mutate({
        resourceKind: 'prospects.prospect',
        resourceId: prospect.id,
        payload,
        operation: () => postProspectsAction(`/prospects/${prospect.id}/delegate`, payload, prospect.updatedAt),
      })
      flash(t('prospects.delegate.flash.done', 'Delegation saved'), 'success')
      onDone()
      onClose()
    },
    [mutate, onClose, onDone, prospect.id, prospect.updatedAt, t],
  )
  return (
    <FormDialog<DelegateValues>
      open={open}
      testId="prospects-delegate-dialog"
      title={t('prospects.delegate.title', 'Delegate outreach')}
      description={t('prospects.delegate.description', 'The operator works drafts and touches for this prospect on your behalf.')}
      fields={fields}
      schema={schema}
      initialValues={{ operatorUserId: currentOperator ?? '' }}
      submitLabel={t('prospects.actions.save', 'Save')}
      onClose={onClose}
      onSubmit={handleSubmit}
    />
  )
}
