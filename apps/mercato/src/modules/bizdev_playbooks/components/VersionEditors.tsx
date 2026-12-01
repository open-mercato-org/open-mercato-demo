"use client"

import * as React from 'react'
import { Plus, Trash2 } from 'lucide-react'
import type { CrudCustomFieldRenderProps } from '@open-mercato/ui/backend/CrudForm'
import { Button } from '@open-mercato/ui/primitives/button'
import { IconButton } from '@open-mercato/ui/primitives/icon-button'
import { Input } from '@open-mercato/ui/primitives/input'
import { Slider } from '@open-mercato/ui/primitives/slider'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { LIMITS } from '../data/validators'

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

export function TargetSeatsEditor({ value, setValue, error, disabled }: CrudCustomFieldRenderProps) {
  const t = useT()
  const rows = readSeatRows(value)
  const update = (index: number, patch: Partial<SeatRow>) => setValue(rows.map((row, position) => (position === index ? { ...row, ...patch } : row)))
  return (
    <div className="space-y-3">
      {rows.map((row, index) => (
        <div key={index} className="grid grid-cols-1 items-start gap-2 sm:grid-cols-[1fr_9rem_9rem_5rem_auto]">
          <Input
            value={row.title}
            maxLength={LIMITS.seatTitle}
            disabled={disabled}
            placeholder={t('bizdev_playbooks.version.seats.title', 'Title (e.g. COO)')}
            aria-label={t('bizdev_playbooks.version.seats.title', 'Title (e.g. COO)')}
            onChange={(event) => update(index, { title: event.target.value })}
          />
          <Input
            value={row.seniority}
            maxLength={LIMITS.seatSeniority}
            disabled={disabled}
            placeholder={t('bizdev_playbooks.version.seats.seniority', 'Seniority')}
            aria-label={t('bizdev_playbooks.version.seats.seniority', 'Seniority')}
            onChange={(event) => update(index, { seniority: event.target.value })}
          />
          <Input
            value={row.department}
            maxLength={LIMITS.seatDepartment}
            disabled={disabled}
            placeholder={t('bizdev_playbooks.version.seats.department', 'Department')}
            aria-label={t('bizdev_playbooks.version.seats.department', 'Department')}
            onChange={(event) => update(index, { department: event.target.value })}
          />
          <Input
            type="number"
            min={1}
            max={5}
            value={String(row.priority)}
            disabled={disabled}
            aria-label={t('bizdev_playbooks.version.seats.priority', 'Priority (1–5)')}
            onChange={(event) => update(index, { priority: toInt(event.target.value, 1) })}
          />
          <IconButton
            type="button"
            variant="ghost"
            size="sm"
            disabled={disabled}
            aria-label={t('bizdev_playbooks.actions.remove', 'Remove')}
            onClick={() => setValue(rows.filter((_, position) => position !== index))}
          >
            <Trash2 className="size-4" aria-hidden />
          </IconButton>
        </div>
      ))}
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
      <FieldError error={error} />
    </div>
  )
}

export function TriggersEditor({ value, setValue, error, disabled }: CrudCustomFieldRenderProps) {
  const t = useT()
  const rows = readTriggerRows(value)
  const update = (index: number, patch: Partial<TriggerRow>) => setValue(rows.map((row, position) => (position === index ? { ...row, ...patch } : row)))
  return (
    <div className="space-y-3">
      {rows.map((row, index) => (
        <div key={index} className="grid grid-cols-1 items-start gap-2 sm:grid-cols-[12rem_1fr_7rem_auto]">
          <Input
            value={row.key}
            maxLength={LIMITS.triggerKey}
            disabled={disabled}
            placeholder={t('bizdev_playbooks.version.triggers.keyPlaceholder', 'trigger:new_coo')}
            aria-label={t('bizdev_playbooks.version.triggers.key', 'Fact key')}
            onChange={(event) => update(index, { key: event.target.value })}
          />
          <Input
            value={row.label}
            maxLength={LIMITS.triggerLabel}
            disabled={disabled}
            placeholder={t('bizdev_playbooks.version.triggers.label', 'Label')}
            aria-label={t('bizdev_playbooks.version.triggers.label', 'Label')}
            onChange={(event) => update(index, { label: event.target.value })}
          />
          <Input
            type="number"
            min={1}
            max={LIMITS.triggerMaxAgeDays}
            value={String(row.maxAgeDays)}
            disabled={disabled}
            aria-label={t('bizdev_playbooks.version.triggers.maxAgeDays', 'Max age (days)')}
            onChange={(event) => update(index, { maxAgeDays: toInt(event.target.value, 1) })}
          />
          <IconButton
            type="button"
            variant="ghost"
            size="sm"
            disabled={disabled}
            aria-label={t('bizdev_playbooks.actions.remove', 'Remove')}
            onClick={() => setValue(rows.filter((_, position) => position !== index))}
          >
            <Trash2 className="size-4" aria-hidden />
          </IconButton>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled || rows.length >= LIMITS.triggers}
        onClick={() => setValue([...rows, { key: '', label: '', maxAgeDays: 120 }])}
      >
        <Plus className="size-4" aria-hidden />
        {t('bizdev_playbooks.version.triggers.add', 'Add trigger')}
      </Button>
      <FieldError error={error} />
    </div>
  )
}
