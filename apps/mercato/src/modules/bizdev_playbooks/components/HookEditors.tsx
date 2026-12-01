"use client"

import * as React from 'react'
import { Plus, Trash2 } from 'lucide-react'
import type { CrudCustomFieldRenderProps } from '@open-mercato/ui/backend/CrudForm'
import { ConditionBuilder } from '@open-mercato/core/modules/business_rules/components/ConditionBuilder'
import type { GroupCondition } from '@open-mercato/core/modules/business_rules/components/utils/conditionValidation'
import { Button } from '@open-mercato/ui/primitives/button'
import { CheckboxField } from '@open-mercato/ui/primitives/checkbox-field'
import { IconButton } from '@open-mercato/ui/primitives/icon-button'
import { Input } from '@open-mercato/ui/primitives/input'
import { Textarea } from '@open-mercato/ui/primitives/textarea'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { HOOK_CHANNELS, LIMITS, conditionNodeSchema, type ConditionNode } from '../data/validators'
import { extractTemplatePlaceholders, renderTemplatePreview } from '../lib/hookRules'

export type FigureRow = { key: string; label: string; value: string; unit: string }

export function readFigureRows(value: unknown): FigureRow[] {
  if (!Array.isArray(value)) return []
  return value.map((entry) => {
    const record = entry && typeof entry === 'object' ? (entry as Record<string, unknown>) : {}
    return {
      key: typeof record.key === 'string' ? record.key : '',
      label: typeof record.label === 'string' ? record.label : '',
      value: typeof record.value === 'string' ? record.value : record.value === undefined || record.value === null ? '' : String(record.value),
      unit: typeof record.unit === 'string' ? record.unit : '',
    }
  })
}

export function readCondition(value: unknown): ConditionNode | null {
  const parsed = conditionNodeSchema.safeParse(value)
  return parsed.success ? parsed.data : null
}

function toGroup(node: ConditionNode | null): GroupCondition | null {
  if (!node) return null
  if (Array.isArray((node as { rules?: unknown }).rules)) return node as unknown as GroupCondition
  return { operator: 'AND', rules: [node as unknown as GroupCondition['rules'][number]] }
}

function FieldError({ error }: { error?: string }) {
  if (!error) return null
  return <p className="text-sm text-status-error-text">{error}</p>
}

export function FiguresEditor({ value, setValue, error, disabled }: CrudCustomFieldRenderProps) {
  const t = useT()
  const rows = readFigureRows(value)
  const update = (index: number, patch: Partial<FigureRow>) => setValue(rows.map((row, position) => (position === index ? { ...row, ...patch } : row)))
  return (
    <div className="space-y-3" data-testid="bizdev-figures-editor">
      {rows.map((row, index) => (
        <div key={index} className="grid grid-cols-1 items-start gap-2 sm:grid-cols-[10rem_1fr_7rem_7rem_auto]">
          <Input
            value={row.key}
            maxLength={LIMITS.figureKey}
            disabled={disabled}
            placeholder="dispatch_time"
            aria-label={t('bizdev_playbooks.hooks.figures.key', 'Key')}
            onChange={(event) => update(index, { key: event.target.value })}
          />
          <Input
            value={row.label}
            maxLength={LIMITS.figureLabel}
            disabled={disabled}
            placeholder={t('bizdev_playbooks.hooks.figures.label', 'Label')}
            aria-label={t('bizdev_playbooks.hooks.figures.label', 'Label')}
            onChange={(event) => update(index, { label: event.target.value })}
          />
          <Input
            value={row.value}
            maxLength={LIMITS.figureValue}
            disabled={disabled}
            placeholder="-32"
            aria-label={t('bizdev_playbooks.hooks.figures.value', 'Value')}
            onChange={(event) => update(index, { value: event.target.value })}
          />
          <Input
            value={row.unit}
            maxLength={LIMITS.figureUnit}
            disabled={disabled}
            placeholder="%"
            aria-label={t('bizdev_playbooks.hooks.figures.unit', 'Unit')}
            onChange={(event) => update(index, { unit: event.target.value })}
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
        disabled={disabled || rows.length >= LIMITS.figures}
        onClick={() => setValue([...rows, { key: '', label: '', value: '', unit: '' }])}
      >
        <Plus className="size-4" aria-hidden />
        {t('bizdev_playbooks.hooks.figures.add', 'Add figure')}
      </Button>
      <FieldError error={error} />
    </div>
  )
}

export function ChannelsEditor({ value, setValue, error, disabled }: CrudCustomFieldRenderProps) {
  const t = useT()
  const selected = Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : []
  return (
    <div className="space-y-2">
      {HOOK_CHANNELS.map((channel) => (
        <CheckboxField
          key={channel}
          label={t(`bizdev_playbooks.channels.${channel}`, channel)}
          checked={selected.includes(channel)}
          disabled={disabled}
          data-testid={`bizdev-channel-${channel}`}
          onCheckedChange={(checked) =>
            setValue(checked === true ? [...selected.filter((entry) => entry !== channel), channel] : selected.filter((entry) => entry !== channel))
          }
        />
      ))}
      <FieldError error={error} />
    </div>
  )
}

export function ConditionEditor({ id, value, setValue, error, disabled }: CrudCustomFieldRenderProps) {
  const t = useT()
  const [mode, setMode] = React.useState<'builder' | 'json'>('builder')
  const [draft, setDraft] = React.useState('')
  const [jsonError, setJsonError] = React.useState<string | null>(null)
  const node = readCondition(value)

  const openJson = () => {
    setDraft(node ? JSON.stringify(node, null, 2) : '')
    setJsonError(null)
    setMode('json')
  }

  const applyJson = (text: string) => {
    setDraft(text)
    if (!text.trim()) {
      setJsonError(null)
      setValue(null)
      return
    }
    try {
      const parsed = conditionNodeSchema.safeParse(JSON.parse(text))
      if (!parsed.success) {
        setJsonError(t('bizdev_playbooks.hooks.condition.invalidShape', 'Not a valid condition expression.'))
        return
      }
      setJsonError(null)
      setValue(parsed.data)
    } catch {
      setJsonError(t('bizdev_playbooks.hooks.condition.invalidJson', 'Invalid JSON.'))
    }
  }

  return (
    <div className="space-y-3" data-testid={`bizdev-condition-${id}`}>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant={mode === 'builder' ? 'default' : 'outline'} onClick={() => setMode('builder')} disabled={disabled}>
          {t('bizdev_playbooks.hooks.condition.builder', 'Builder')}
        </Button>
        <Button type="button" size="sm" variant={mode === 'json' ? 'default' : 'outline'} onClick={openJson} disabled={disabled}>
          {t('bizdev_playbooks.hooks.condition.json', 'JSON')}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setValue(null)} disabled={disabled || !node}>
          {t('bizdev_playbooks.hooks.condition.clear', 'Clear')}
        </Button>
      </div>
      {mode === 'builder' ? (
        <ConditionBuilder
          value={toGroup(node)}
          onChangeAction={(group) => setValue(group)}
          maxDepth={4}
        />
      ) : (
        <Textarea
          value={draft}
          rows={10}
          disabled={disabled}
          className="font-mono text-xs"
          aria-label={t('bizdev_playbooks.hooks.condition.json', 'JSON')}
          onChange={(event) => applyJson(event.target.value)}
        />
      )}
      <p className="text-xs text-muted-foreground">
        {t(
          'bizdev_playbooks.hooks.condition.help',
          'Fields: company.industry, company.headcount, company.country, company.isCustomer, person.seat, person.seniority, person.warmthLevel, factKeys, facts.<key>.value, triggerKeys, triggers.<key>.ageDays (keys use _ instead of :, e.g. trigger_new_coo).',
        )}
      </p>
      {jsonError ? <p className="text-sm text-status-error-text">{jsonError}</p> : null}
      <FieldError error={error} />
    </div>
  )
}

export function TemplateEditor({ value, setValue, error, disabled, values }: CrudCustomFieldRenderProps) {
  const t = useT()
  const text = typeof value === 'string' ? value : ''
  const figures = readFigureRows(values?.publishedFigures).filter((figure) => figure.key.trim())
  const placeholders = extractTemplatePlaceholders(text)
  const figureKeys = new Set(figures.map((figure) => figure.key))
  const missing = placeholders.figureKeys.filter((key) => !figureKeys.has(key))
  const preview = renderTemplatePreview(text, {
    firstName: t('bizdev_playbooks.hooks.template.sampleFirstName', 'Jana'),
    companyName: t('bizdev_playbooks.hooks.template.sampleCompany', 'Example Freight GmbH'),
    figures: figures.map((figure) => ({ key: figure.key, label: figure.label, value: figure.value, unit: figure.unit || null })),
  })
  return (
    <div className="space-y-3">
      <Textarea
        value={text}
        rows={5}
        maxLength={LIMITS.messageTemplate}
        disabled={disabled}
        aria-label={t('bizdev_playbooks.hooks.fields.messageTemplate', 'Message template')}
        onChange={(event) => setValue(event.target.value)}
      />
      <p className="text-xs text-muted-foreground">
        {t('bizdev_playbooks.hooks.template.count', '{count} / {max} characters', { count: text.length, max: LIMITS.messageTemplate })}
        {' · '}
        {t('bizdev_playbooks.hooks.template.placeholders', 'Placeholders: {{person.firstName}}, {{company.name}}, {{fact.<key>}}, {{figure.<key>}}')}
      </p>
      {missing.length ? (
        <p className="text-sm text-status-warning-text">
          {t('bizdev_playbooks.hooks.template.missingFigures', 'Unknown figure keys: {keys}', { keys: missing.join(', ') })}
        </p>
      ) : null}
      {text.trim() ? (
        <div className="rounded-md border border-border bg-muted p-3 text-sm" data-testid="bizdev-template-preview">
          <p className="mb-1 text-xs font-medium text-muted-foreground">{t('bizdev_playbooks.hooks.template.preview', 'Preview')}</p>
          <p className="whitespace-pre-wrap">{preview}</p>
        </div>
      ) : null}
      <FieldError error={error} />
    </div>
  )
}
