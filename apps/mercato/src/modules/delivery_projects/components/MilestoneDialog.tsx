"use client"

import * as React from 'react'
import { z } from 'zod'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@open-mercato/ui/primitives/dialog'
import { CrudForm, type CrudField } from '@open-mercato/ui/backend/CrudForm'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { NAME_MAX_LENGTH, SEQUENCE_MAX } from '../data/constants'
import { submitDialogFormOnModEnter } from './dialogKeyboard'

export type MilestoneFormValues = {
  title: string
  dueDate: string
  sequence: number | string
}

const milestoneFormSchema = z.object({
  title: z.string().trim().min(1, 'delivery_projects.errors.titleRequired').max(NAME_MAX_LENGTH, 'delivery_projects.errors.titleTooLong'),
  dueDate: z.string().optional(),
  sequence: z.coerce.number().int().min(0).max(SEQUENCE_MAX),
}) as unknown as z.ZodType<MilestoneFormValues>

type MilestoneDialogProps = {
  open: boolean
  nextSequence: number
  onClose: () => void
  onSubmit: (values: MilestoneFormValues) => Promise<void>
}

export function MilestoneDialog({ open, nextSequence, onClose, onSubmit }: MilestoneDialogProps) {
  const t = useT()
  const [formKey, setFormKey] = React.useState(0)
  React.useEffect(() => {
    if (!open) setFormKey((current) => current + 1)
  }, [open])

  const fields = React.useMemo<CrudField[]>(() => [
    { id: 'title', label: t('delivery_projects.milestones.fields.title', 'Title'), type: 'text', required: true, maxLength: NAME_MAX_LENGTH },
    { id: 'dueDate', label: t('delivery_projects.milestones.fields.dueDate', 'Due date'), type: 'date' },
    { id: 'sequence', label: t('delivery_projects.milestones.fields.sequence', 'Order'), type: 'number' },
  ], [t])

  const initialValues = React.useMemo<Partial<MilestoneFormValues>>(() => ({ title: '', dueDate: '', sequence: nextSequence }), [nextSequence])

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose() }}>
      <DialogContent className="sm:max-w-lg" onKeyDown={submitDialogFormOnModEnter}>
        <DialogHeader>
          <DialogTitle>{t('delivery_projects.milestones.dialog.title', 'Add milestone')}</DialogTitle>
          <DialogDescription>{t('delivery_projects.milestones.dialog.description', 'Milestones are shown in order on the project checklist.')}</DialogDescription>
        </DialogHeader>
        <CrudForm<MilestoneFormValues>
          key={formKey}
          embedded
          fields={fields}
          schema={milestoneFormSchema}
          initialValues={initialValues}
          submitLabel={t('delivery_projects.milestones.dialog.submit', 'Add milestone')}
          onSubmit={async (values) => {
            await onSubmit(values)
            onClose()
          }}
        />
      </DialogContent>
    </Dialog>
  )
}

export default MilestoneDialog
