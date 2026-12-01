"use client"

import * as React from 'react'
import { z } from 'zod'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@open-mercato/ui/primitives/dialog'
import { CrudForm, type CrudField } from '@open-mercato/ui/backend/CrudForm'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { MEMBER_ROLES } from '../data/constants'
import { submitDialogFormOnModEnter } from './dialogKeyboard'
import { loadUserOptions } from './userLookup'

export type MemberFormValues = {
  userId: string
  role: string
}

const memberFormSchema = z.object({
  userId: z.string().uuid('delivery_projects.errors.userRequired'),
  role: z.enum(MEMBER_ROLES),
}) as unknown as z.ZodType<MemberFormValues>

type MemberDialogProps = {
  open: boolean
  onClose: () => void
  onSubmit: (values: MemberFormValues) => Promise<void>
}

export function MemberDialog({ open, onClose, onSubmit }: MemberDialogProps) {
  const t = useT()
  const [formKey, setFormKey] = React.useState(0)
  React.useEffect(() => {
    if (!open) setFormKey((current) => current + 1)
  }, [open])

  const fields = React.useMemo<CrudField[]>(() => [
    {
      id: 'userId',
      label: t('delivery_projects.team.fields.user', 'User'),
      type: 'combobox',
      required: true,
      loadOptions: loadUserOptions,
      allowCustomValues: false,
      placeholder: t('delivery_projects.form.fields.userPlaceholder', 'Search users by name or email'),
    },
    {
      id: 'role',
      label: t('delivery_projects.team.fields.role', 'Role'),
      type: 'select',
      required: true,
      options: MEMBER_ROLES.map((role) => ({ value: role, label: t(`delivery_projects.role.${role}`, role) })),
    },
  ], [t])

  const initialValues = React.useMemo<Partial<MemberFormValues>>(() => ({ role: 'member' }), [])

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose() }}>
      <DialogContent className="sm:max-w-lg" onKeyDown={submitDialogFormOnModEnter}>
        <DialogHeader>
          <DialogTitle>{t('delivery_projects.team.dialog.title', 'Add team member')}</DialogTitle>
          <DialogDescription>{t('delivery_projects.team.dialog.description', 'Pick a user and the role they play on this project.')}</DialogDescription>
        </DialogHeader>
        <CrudForm<MemberFormValues>
          key={formKey}
          embedded
          fields={fields}
          schema={memberFormSchema}
          initialValues={initialValues}
          submitLabel={t('delivery_projects.team.dialog.submit', 'Add member')}
          onSubmit={async (values) => {
            await onSubmit(values)
            onClose()
          }}
        />
      </DialogContent>
    </Dialog>
  )
}

export default MemberDialog
