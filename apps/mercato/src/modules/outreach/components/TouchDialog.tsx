"use client"

import * as React from 'react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { Button } from '@open-mercato/ui/primitives/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@open-mercato/ui/primitives/dialog'
import { Input } from '@open-mercato/ui/primitives/input'
import { Label } from '@open-mercato/ui/primitives/label'
import { Textarea } from '@open-mercato/ui/primitives/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@open-mercato/ui/primitives/select'
import { TEXT_LIMITS, TOUCH_ACTIONS, TOUCH_CHANNELS, TOUCH_OUTCOMES } from '../data/constants'
import { countCharacters } from '../lib/channels'
import { submitFormOnModEnter } from './dialogKeyboard'

export type TouchFormValues = {
  channel: string
  action: string
  outcome: string
  occurredAt: string
  text: string
  note: string
  draftId: string | null
}

type TouchDialogProps = {
  open: boolean
  initial: TouchFormValues
  title: string
  onClose: () => void
  onSubmit: (values: TouchFormValues) => Promise<string | null>
}

function toLocalInputValue(date: Date): string {
  const offset = date.getTimezoneOffset() * 60_000
  return new Date(date.getTime() - offset).toISOString().slice(0, 16)
}

export function nowForInput(): string {
  return toLocalInputValue(new Date())
}

function SelectField({
  id,
  label,
  value,
  options,
  onChange,
  translate,
}: {
  id: string
  label: string
  value: string
  options: readonly string[]
  onChange: (value: string) => void
  translate: (value: string) => string
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id} data-testid={id}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option} value={option}>
              {translate(option)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

export function TouchDialog({ open, initial, title, onClose, onSubmit }: TouchDialogProps) {
  const t = useT()
  const [values, setValues] = React.useState<TouchFormValues>(initial)
  const [error, setError] = React.useState<string | null>(null)
  const [submitting, setSubmitting] = React.useState(false)

  React.useEffect(() => {
    if (open) {
      setValues(initial)
      setError(null)
    }
  }, [initial, open])

  const textTooLong = countCharacters(values.text) > TEXT_LIMITS.touchText
  const noteTooLong = countCharacters(values.note) > TEXT_LIMITS.touchNote

  const update = (patch: Partial<TouchFormValues>) => setValues((current) => ({ ...current, ...patch }))

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (submitting || textTooLong || noteTooLong) return
    setSubmitting(true)
    setError(null)
    try {
      const failure = await onSubmit(values)
      if (failure) setError(failure)
      else onClose()
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose() }}>
      <DialogContent className="sm:max-w-lg" onKeyDown={submitFormOnModEnter} data-testid="outreach-touch-dialog">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {t('outreach.touchDialog.description', 'Log what a person already did outside the app. Nothing is sent from here.')}
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-3" onSubmit={handleSubmit}>
          <div className="grid gap-3 sm:grid-cols-3">
            <SelectField
              id="outreach-touch-channel"
              label={t('outreach.touchDialog.channel', 'Channel')}
              value={values.channel}
              options={TOUCH_CHANNELS}
              onChange={(channel) => update({ channel })}
              translate={(value) => t(`outreach.touch.channel.${value}`, value)}
            />
            <SelectField
              id="outreach-touch-action"
              label={t('outreach.touchDialog.action', 'Action')}
              value={values.action}
              options={TOUCH_ACTIONS}
              onChange={(action) => update({ action })}
              translate={(value) => t(`outreach.touch.action.${value}`, value)}
            />
            <SelectField
              id="outreach-touch-outcome"
              label={t('outreach.touchDialog.outcome', 'Outcome')}
              value={values.outcome}
              options={TOUCH_OUTCOMES}
              onChange={(outcome) => update({ outcome })}
              translate={(value) => t(`outreach.touch.outcome.${value}`, value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="outreach-touch-occurred">{t('outreach.touchDialog.occurredAt', 'When')}</Label>
            <Input
              id="outreach-touch-occurred"
              type="datetime-local"
              value={values.occurredAt}
              onChange={(event) => update({ occurredAt: event.target.value })}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="outreach-touch-text">{t('outreach.touchDialog.text', 'Text sent')}</Label>
            <Textarea
              id="outreach-touch-text"
              value={values.text}
              aria-invalid={textTooLong}
              onChange={(event) => update({ text: event.target.value })}
            />
            <p className={textTooLong ? 'text-xs text-status-error-text' : 'text-xs text-muted-foreground'}>
              {countCharacters(values.text)} / {TEXT_LIMITS.touchText}
            </p>
          </div>
          <div className="space-y-1">
            <Label htmlFor="outreach-touch-note">{t('outreach.touchDialog.note', 'Note')}</Label>
            <Textarea
              id="outreach-touch-note"
              value={values.note}
              aria-invalid={noteTooLong}
              onChange={(event) => update({ note: event.target.value })}
            />
            <p className={noteTooLong ? 'text-xs text-status-error-text' : 'text-xs text-muted-foreground'}>
              {countCharacters(values.note)} / {TEXT_LIMITS.touchNote}
            </p>
          </div>
          {error ? (
            <p role="alert" className="text-sm text-status-error-text" data-testid="outreach-touch-error">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('outreach.actions.cancel', 'Cancel')}
            </Button>
            <Button type="submit" disabled={submitting || textTooLong || noteTooLong} data-testid="outreach-touch-submit">
              {t('outreach.touchDialog.submit', 'Log touch')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export default TouchDialog
