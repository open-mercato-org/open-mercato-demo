"use client"

import * as React from 'react'
import type { z } from 'zod'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@open-mercato/ui/primitives/dialog'
import { CrudForm, type CrudField } from '@open-mercato/ui/backend/CrudForm'
import { submitDialogFormOnModEnter } from './dialogKeyboard'

type FormDialogProps<TValues extends Record<string, unknown>> = {
  open: boolean
  title: string
  description?: string
  fields: CrudField[]
  schema: z.ZodType<TValues>
  initialValues: Partial<TValues>
  submitLabel: string
  testId: string
  onClose: () => void
  onSubmit: (values: TValues) => Promise<void>
}

export function FormDialog<TValues extends Record<string, unknown>>(props: FormDialogProps<TValues>) {
  const [formKey, setFormKey] = React.useState(0)
  const { open, onClose } = props
  React.useEffect(() => {
    if (!open) setFormKey((current) => current + 1)
  }, [open])
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose() }}>
      <DialogContent className="sm:max-w-lg" onKeyDown={submitDialogFormOnModEnter} data-testid={props.testId}>
        <DialogHeader>
          <DialogTitle>{props.title}</DialogTitle>
          {props.description ? <DialogDescription>{props.description}</DialogDescription> : null}
        </DialogHeader>
        <CrudForm<TValues>
          key={formKey}
          embedded
          fields={props.fields}
          schema={props.schema}
          initialValues={props.initialValues}
          submitLabel={props.submitLabel}
          onSubmit={props.onSubmit}
        />
      </DialogContent>
    </Dialog>
  )
}

export default FormDialog
