"use client"

import * as React from 'react'
import { CalendarClock, KeyRound, Plus, Trash2 } from 'lucide-react'
import type { CrudCustomFieldRenderProps } from '@open-mercato/ui/backend/CrudForm'
import { Button } from '@open-mercato/ui/primitives/button'
import { IconButton } from '@open-mercato/ui/primitives/icon-button'
import { Input } from '@open-mercato/ui/primitives/input'
import { LinkButton } from '@open-mercato/ui/primitives/link-button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@open-mercato/ui/primitives/select'
import { Slider } from '@open-mercato/ui/primitives/slider'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { LIMITS } from '../data/validators'
import { deriveTriggerKey } from '../lib/triggerKey'
import { SENIORITY_OPTIONS } from '../lib/vocabulary'

export type WeightsValue = { fit: number; warmth: number; timing: number }
export type ThresholdsValue = { hot: number; warm: number }
export type SeatRow = { title: string; seniority: string; department: string; priority: number }
export type TriggerRow = { key: string; label: string; maxAgeDays: number }

const WEIGHT_KEYS = ['fit', 'warmth', 'timing'] as const

function toInt(value: unknown, fallback: number): number {
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) ? Math.round(parsed) : fallback
}

export function readWeights(value: unknown): WeightsValue {
  const record = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  return { fit: toInt(record.fit, 0), warmth: toInt(record.warmth, 0), timing: toInt(record.timing, 0) }
}

export function readThresholds(value: unknown): ThresholdsValue {
  const record = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  return { hot: toInt(record.hot, 70), warm: toInt(record.warm, 45) }
}

export function readSeatRows(value: unknown): SeatRow[] {
  if (!Array.isArray(value)) return []
  return value.map((entry) => {
    const record = entry && typeof entry === 'object' ? (entry as Record<string, unknown>) : {}
    return {
      title: typeof record.title === 'string' ? record.title : '',
      seniority: typeof record.seniority === 'string' ? record.seniority : '',
      department: typeof record.department === 'string' ? record.department : '',
      priority: toInt(record.priority, 1),
    }
  })
}

export function readTriggerRows(value: unknown): TriggerRow[] {
  if (!Array.isArray(value)) return []
  return value.map((entry) => {
    const record = entry && typeof entry === 'object' ? (entry as Record<string, unknown>) : {}
    return {
      key: typeof record.key === 'string' ? record.key : '',
      label: typeof record.label === 'string' ? record.label : '',
      maxAgeDays: toInt(record.maxAgeDays, 90),
    }
  })
}

export function weightsSum(weights: WeightsValue): number {
  return weights.fit + weights.warmth + weights.timing
}

function FieldError({ error }: { error?: string }) {
  if (!error) return null
  return <p className="text-sm text-status-error-text">{error}</p>
}

export function WeightsEditor({ value, setValue, error, disabled }: CrudCustomFieldRenderProps) {
  const t = useT()
  const weights = readWeights(value)
  const sum = weightsSum(weights)
  const update = (key: (typeof WEIGHT_KEYS)[number], next: number) => setValue({ ...weights, [key]: Math.max(0, Math.min(100, next)) })
  return (
    <div className="space-y-4" data-testid="bizdev-weights-editor">
      {WEIGHT_KEYS.map((key) => (
        <div key={key} className="grid grid-cols-1 items-center gap-3 sm:grid-cols-[8rem_1fr_5rem]">
          <span className="text-sm font-medium">{t(`bizdev_playbooks.version.weights.${key}`, key)}</span>
          <Slider
            min={0}
            max={100}
            step={1}
            value={[weights[key]]}
            disabled={disabled}
            aria-label={t(`bizdev_playbooks.version.weights.${key}`, key)}
            onValueChange={(next) => update(key, next[0] ?? 0)}
          />
          <Input
            type="number"
            min={0}
            max={100}
            value={String(weights[key])}
            disabled={disabled}
            aria-label={t(`bizdev_playbooks.version.weights.${key}`, key)}
            data-testid={`bizdev-weight-${key}`}
            onChange={(event) => update(key, toInt(event.target.value, 0))}
          />
        </div>
      ))}
      <p
        className={sum === 100 ? 'text-sm text-muted-foreground' : 'text-sm text-status-error-text'}
        data-testid="bizdev-weights-sum"
        aria-live="polite"
      >
        {sum === 100
          ? t('bizdev_playbooks.version.weights.sumOk', 'Total: {sum} / 100', { sum })
          : t('bizdev_playbooks.version.weights.sumInvalid', 'Total: {sum} / 100 — weights must add up to 100', { sum })}
      </p>
      <FieldError error={error} />
    </div>
  )
}

export function ThresholdsEditor({ value, setValue, error, disabled }: CrudCustomFieldRenderProps) {
  const t = useT()
  const thresholds = readThresholds(value)
  const valid = thresholds.warm > 0 && thresholds.warm < thresholds.hot && thresholds.hot <= 100
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm">
          <span className="font-medium">{t('bizdev_playbooks.version.thresholds.hot', 'Hot from')}</span>
          <Input
            type="number"
            min={1}
            max={100}
            value={String(thresholds.hot)}
            disabled={disabled}
            onChange={(event) => setValue({ ...thresholds, hot: toInt(event.target.value, 0) })}
          />
        </label>
        <label className="space-y-1 text-sm">
          <span className="font-medium">{t('bizdev_playbooks.version.thresholds.warm', 'Warm from')}</span>
          <Input
            type="number"
            min={1}
            max={100}
            value={String(thresholds.warm)}
            disabled={disabled}
            onChange={(event) => setValue({ ...thresholds, warm: toInt(event.target.value, 0) })}
          />
        </label>
      </div>
      {!valid ? (
        <p className="text-sm text-status-error-text">
          {t('bizdev_playbooks.errors.thresholdsOrder', 'Thresholds must satisfy 0 < warm < hot ≤ 100.')}
        </p>
      ) : null}
      <FieldError error={error} />
    </div>
  )
}

const SENIORITY_NONE = '__none__'
const PRIORITY_VALUES = [1, 2, 3, 4, 5] as const

function PriorityMarker({ priority }: { priority: number }) {
  const tone = priority <= 1
    ? 'bg-primary text-primary-foreground'
    : priority === 2
      ? 'bg-muted text-foreground ring-1 ring-border'
      : 'bg-muted text-muted-foreground'
  return (
    <span className={`hidden size-8 shrink-0 items-center sm:flex justify-center rounded-full text-xs font-semibold ${tone}`} aria-hidden>
      {priority}
    </span>
  )
}

function ColumnLabel({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={`text-xs font-medium text-muted-foreground ${className ?? ''}`}>{children}</span>
}

function RemoveRowButton({ disabled, label, onClick }: { disabled?: boolean; label: string; onClick: () => void }) {
  return (
    <IconButton
      type="button"
      variant="ghost"
      size="sm"
      disabled={disabled}
      aria-label={label}
      className="text-muted-foreground hover:text-status-error-text sm:opacity-0 sm:group-hover/row:opacity-100 sm:focus-visible:opacity-100"
      onClick={onClick}
    >
      <Trash2 className="size-4" aria-hidden />
    </IconButton>
  )
}

function seniorityLabel(t: ReturnType<typeof useT>, value: string): string {
  return (SENIORITY_OPTIONS as readonly string[]).includes(value)
    ? t(`bizdev_playbooks.rules.option.${value}`, value)
    : value
}

export function TargetSeatsEditor({ value, setValue, error, disabled }: CrudCustomFieldRenderProps) {
  const t = useT()
  const rows = readSeatRows(value)
  const update = (index: number, patch: Partial<SeatRow>) => setValue(rows.map((row, position) => (position === index ? { ...row, ...patch } : row)))
  const seatGrid = 'sm:grid-cols-[2rem_minmax(0,1.3fr)_8rem_minmax(0,1fr)_4.5rem_2rem]'
  return (
    <div className="space-y-2" data-testid="bizdev-seats-editor">
      {rows.length ? (
        <div className={`hidden items-center gap-2 px-3 sm:grid ${seatGrid}`} aria-hidden>
          <ColumnLabel className="text-center">#</ColumnLabel>
          <ColumnLabel>{t('bizdev_playbooks.version.seats.columns.title', 'Title')}</ColumnLabel>
          <ColumnLabel>{t('bizdev_playbooks.version.seats.seniority', 'Seniority')}</ColumnLabel>
          <ColumnLabel>{t('bizdev_playbooks.version.seats.department', 'Department')}</ColumnLabel>
          <ColumnLabel>{t('bizdev_playbooks.version.seats.columns.priority', 'Priority')}</ColumnLabel>
          <span />
        </div>
      ) : (
        <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-sm text-muted-foreground">
          {t('bizdev_playbooks.version.seats.empty', 'No target seats yet. Add the roles you want to reach first.')}
        </p>
      )}
      {rows.map((row, index) => {
        const seniorityKnown = !row.seniority || (SENIORITY_OPTIONS as readonly string[]).includes(row.seniority)
        return (
          <div
            key={index}
            className={`group/row grid grid-cols-2 items-center gap-2 rounded-lg border border-border bg-background p-3 transition-colors hover:border-input ${seatGrid}`}
            data-testid={`bizdev-seat-row-${index}`}
          >
            <PriorityMarker priority={row.priority} />
            <Input
              className="col-span-2 sm:col-span-1"
              value={row.title}
              maxLength={LIMITS.seatTitle}
              disabled={disabled}
              placeholder={t('bizdev_playbooks.version.seats.title', 'Title (e.g. COO)')}
              aria-label={t('bizdev_playbooks.version.seats.title', 'Title (e.g. COO)')}
              onChange={(event) => update(index, { title: event.target.value })}
            />
            <Select
              value={row.seniority || SENIORITY_NONE}
              disabled={disabled}
              onValueChange={(next) => update(index, { seniority: next === SENIORITY_NONE ? '' : next })}
            >
              <SelectTrigger
                aria-label={t('bizdev_playbooks.version.seats.seniority', 'Seniority')}
              >
                <SelectValue placeholder={t('bizdev_playbooks.version.seats.seniority', 'Seniority')} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={SENIORITY_NONE}>{t('bizdev_playbooks.version.seats.anySeniority', 'Any seniority')}</SelectItem>
                {SENIORITY_OPTIONS.map((option) => (
                  <SelectItem key={option} value={option}>{seniorityLabel(t, option)}</SelectItem>
                ))}
                {!seniorityKnown ? <SelectItem value={row.seniority}>{row.seniority}</SelectItem> : null}
              </SelectContent>
            </Select>
            <Input
              value={row.department}
              maxLength={LIMITS.seatDepartment}
              disabled={disabled}
              placeholder={t('bizdev_playbooks.version.seats.departmentPlaceholder', 'e.g. operations')}
              aria-label={t('bizdev_playbooks.version.seats.department', 'Department')}
              onChange={(event) => update(index, { department: event.target.value })}
            />
            <Select
              value={String(row.priority)}
              disabled={disabled}
              onValueChange={(next) => update(index, { priority: toInt(next, 1) })}
            >
              <SelectTrigger aria-label={t('bizdev_playbooks.version.seats.priority', 'Priority (1–5)')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PRIORITY_VALUES.map((priority) => (
                  <SelectItem key={priority} value={String(priority)}>{String(priority)}</SelectItem>
                ))}
                {!(PRIORITY_VALUES as readonly number[]).includes(row.priority) ? (
                  <SelectItem value={String(row.priority)}>{String(row.priority)}</SelectItem>
                ) : null}
              </SelectContent>
            </Select>
            <RemoveRowButton
              disabled={disabled}
              label={t('bizdev_playbooks.actions.remove', 'Remove')}
              onClick={() => setValue(rows.filter((_, position) => position !== index))}
            />
          </div>
        )
      })}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || rows.length >= LIMITS.targetSeats}
          onClick={() => setValue([...rows, { title: '', seniority: '', department: '', priority: rows.length + 1 > 5 ? 5 : rows.length + 1 }])}
        >
          <Plus className="size-4" aria-hidden />
          {t('bizdev_playbooks.version.seats.add', 'Add seat')}
        </Button>
        {rows.length ? (
          <span className="text-xs text-muted-foreground">
            {t('bizdev_playbooks.version.seats.priorityHint', '1 = reach first')}
          </span>
        ) : null}
      </div>
      <FieldError error={error} />
    </div>
  )
}

export function TriggersEditor({ value, setValue, error, disabled }: CrudCustomFieldRenderProps) {
  const t = useT()
  const rows = readTriggerRows(value)
  const [autoKeys, setAutoKeys] = React.useState<boolean[]>([])
  const [editingKeys, setEditingKeys] = React.useState<boolean[]>([])
  const update = (index: number, patch: Partial<TriggerRow>) => setValue(rows.map((row, position) => (position === index ? { ...row, ...patch } : row)))
  const setFlag = (setter: React.Dispatch<React.SetStateAction<boolean[]>>, index: number, flag: boolean) =>
    setter((current) => {
      const next = [...current]
      next[index] = flag
      return next
    })
  const removeFlag = (current: boolean[], index: number) => current.filter((_, position) => position !== index)
  const handleLabelChange = (index: number, label: string) => {
    if (autoKeys[index]) update(index, { label, key: deriveTriggerKey(label) })
    else update(index, { label })
  }
  return (
    <div className="space-y-2" data-testid="bizdev-triggers-editor">
      {!rows.length ? (
        <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-sm text-muted-foreground">
          {t('bizdev_playbooks.version.triggers.empty', 'No dated triggers yet. Add events that make a company worth contacting now.')}
        </p>
      ) : null}
      {rows.map((row, index) => {
        const showKeyInput = editingKeys[index] === true || (!row.key && !autoKeys[index])
        return (
          <div
            key={index}
            className="group/row space-y-2 rounded-lg border border-border bg-background p-3 transition-colors hover:border-input"
            data-testid={`bizdev-trigger-row-${index}`}
          >
            <div className="flex flex-wrap items-center gap-2">
              <CalendarClock className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <Input
                className="min-w-0 flex-1 basis-48"
                inputClassName="font-medium"
                value={row.label}
                maxLength={LIMITS.triggerLabel}
                disabled={disabled}
                placeholder={t('bizdev_playbooks.version.triggers.labelPlaceholder', 'e.g. New COO hired')}
                aria-label={t('bizdev_playbooks.version.triggers.label', 'Label')}
                onChange={(event) => handleLabelChange(index, event.target.value)}
              />
              <span className="flex items-center gap-2 text-sm">
                <span className="text-muted-foreground">{t('bizdev_playbooks.version.triggers.within', 'within')}</span>
                <Input
                  className="w-20"
                  type="number"
                  min={1}
                  max={LIMITS.triggerMaxAgeDays}
                  value={String(row.maxAgeDays)}
                  disabled={disabled}
                  aria-label={t('bizdev_playbooks.version.triggers.maxAgeDays', 'Max age (days)')}
                  onChange={(event) => update(index, { maxAgeDays: toInt(event.target.value, 1) })}
                />
                <span className="text-muted-foreground">{t('bizdev_playbooks.version.triggers.days', 'days')}</span>
              </span>
              <RemoveRowButton
                disabled={disabled}
                label={t('bizdev_playbooks.actions.remove', 'Remove')}
                onClick={() => {
                  setAutoKeys((current) => removeFlag(current, index))
                  setEditingKeys((current) => removeFlag(current, index))
                  setValue(rows.filter((_, position) => position !== index))
                }}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2 pl-6 text-xs text-muted-foreground">
              <KeyRound className="size-3.5 shrink-0" aria-hidden />
              {showKeyInput ? (
                <Input
                  size="sm"
                  className="max-w-xs"
                  inputClassName="font-mono text-xs text-foreground"
                  value={row.key}
                  maxLength={LIMITS.triggerKey}
                  disabled={disabled}
                  placeholder={t('bizdev_playbooks.version.triggers.keyPlaceholder', 'trigger:new_coo')}
                  aria-label={t('bizdev_playbooks.version.triggers.key', 'Fact key')}
                  onChange={(event) => {
                    setFlag(setAutoKeys, index, false)
                    update(index, { key: event.target.value })
                  }}
                />
              ) : (
                <span className={row.key ? 'truncate font-mono' : 'truncate italic'} data-testid={`bizdev-trigger-key-${index}`}>
                  {row.key || t('bizdev_playbooks.version.triggers.keyPending', 'key is generated from the label')}
                </span>
              )}
              {autoKeys[index] && !showKeyInput ? (
                <span>{t('bizdev_playbooks.version.triggers.keyAuto', '(auto)')}</span>
              ) : null}
              {!disabled ? (
                <LinkButton
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => setFlag(setEditingKeys, index, !showKeyInput)}
                  disabled={showKeyInput && !row.key}
                >
                  {showKeyInput
                    ? t('bizdev_playbooks.version.triggers.keyDone', 'Done')
                    : t('bizdev_playbooks.version.triggers.keyEdit', 'Edit key')}
                </LinkButton>
              ) : null}
            </div>
          </div>
        )
      })}
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled || rows.length >= LIMITS.triggers}
        onClick={() => {
          setAutoKeys((current) => {
            const next = [...current]
            next[rows.length] = true
            return next
          })
          setValue([...rows, { key: '', label: '', maxAgeDays: 120 }])
        }}
      >
        <Plus className="size-4" aria-hidden />
        {t('bizdev_playbooks.version.triggers.add', 'Add trigger')}
      </Button>
      <FieldError error={error} />
    </div>
  )
}
