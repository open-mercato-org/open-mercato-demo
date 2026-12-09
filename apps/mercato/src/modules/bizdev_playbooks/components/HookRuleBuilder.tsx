"use client"

import * as React from 'react'
import { Building2, CalendarClock, Code2, FileSearch, Layers, Plus, Sparkles, Trash2, UserRound } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { fetchCrudList } from '@open-mercato/ui/backend/utils/crud'
import { Button } from '@open-mercato/ui/primitives/button'
import { IconButton } from '@open-mercato/ui/primitives/icon-button'
import { Input } from '@open-mercato/ui/primitives/input'
import { SegmentedControl, SegmentedControlItem } from '@open-mercato/ui/primitives/segmented-control'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@open-mercato/ui/primitives/select'
import { useLocale, useT } from '@open-mercato/shared/lib/i18n/context'
import type { StrategyVersionListItem } from '../api/strategy-versions/route'
import type { ConditionNode } from '../data/validators'
import {
  OPERATORS_BY_KIND,
  RULE_ATTRIBUTES,
  appendAt,
  buildAttributeLeaf,
  buildTriggerGroup,
  defaultLeafFor,
  ensureRootGroup,
  humanizeKey,
  isGroup,
  normalizeTriggerKey,
  pruneEmpty,
  readAttributeRule,
  readTriggerRule,
  removeAt,
  replaceAt,
  type AttributeDefinition,
  type AttributeRule,
  type GroupNode,
  type JoinOperator,
  type LeafNode,
  type Path,
  type TriggerRule,
} from '../lib/ruleTree'
import { COUNTRY_CODES } from '../lib/vocabulary'
import { SuggestedTagsInput, useCountryOptions, type SuggestionOption } from './SuggestedTags'

type Translate = ReturnType<typeof useT>

type TriggerOption = { key: string; label: string; maxAgeDays: number }

type BuilderContextValue = {
  t: Translate
  disabled: boolean
  countryOptions: SuggestionOption[]
  triggerOptions: TriggerOption[]
  update: (path: Path, next: ConditionNode) => void
  remove: (path: Path) => void
  append: (path: Path, child: ConditionNode) => void
}

const BuilderContext = React.createContext<BuilderContextValue | null>(null)

function useBuilder(): BuilderContextValue {
  const context = React.useContext(BuilderContext)
  if (!context) throw new Error('[internal] HookRuleBuilder context missing')
  return context
}

const OPERATOR_LABELS: Record<string, { key: string; fallback: string }> = {
  IN: { key: 'bizdev_playbooks.rules.op.in', fallback: 'is any of' },
  NOT_IN: { key: 'bizdev_playbooks.rules.op.notIn', fallback: 'is none of' },
  '>=': { key: 'bizdev_playbooks.rules.op.gte', fallback: 'at least' },
  '<=': { key: 'bizdev_playbooks.rules.op.lte', fallback: 'at most' },
  '>': { key: 'bizdev_playbooks.rules.op.gt', fallback: 'more than' },
  '<': { key: 'bizdev_playbooks.rules.op.lt', fallback: 'less than' },
  '=': { key: 'bizdev_playbooks.rules.op.eq', fallback: 'exactly' },
  CONTAINS: { key: 'bizdev_playbooks.rules.op.known', fallback: 'is known' },
  NOT_CONTAINS: { key: 'bizdev_playbooks.rules.op.unknown', fallback: 'is not known' },
}

const DEFAULT_TRIGGER_DAYS = 120

function attributeIcon(attribute: AttributeDefinition): LucideIcon {
  if (attribute.id.startsWith('person.')) return UserRound
  if (attribute.kind === 'fact') return FileSearch
  return Building2
}

function attributeLabel(t: Translate, attribute: AttributeDefinition): string {
  return t(attribute.labelKey, attribute.fallback)
}

function optionLabel(t: Translate, value: string): string {
  return t(`bizdev_playbooks.rules.option.${value}`, humanizeKey(value))
}

function joinWords(t: Translate, values: string[], join: 'or' | 'and'): string {
  if (values.length <= 1) return values[0] ?? '…'
  const word = join === 'or' ? t('bizdev_playbooks.rules.word.or', 'or') : t('bizdev_playbooks.rules.word.and', 'and')
  return `${values.slice(0, -1).join(', ')} ${word} ${values[values.length - 1]}`
}

function describeNode(node: ConditionNode, context: { t: Translate; countryLabel: (code: string) => string; triggerLabel: (key: string) => string }): string {
  const { t } = context
  const trigger = readTriggerRule(node)
  if (trigger) {
    return t('bizdev_playbooks.rules.summary.trigger', '{trigger} in the last {days} days', {
      trigger: context.triggerLabel(trigger.key),
      days: String(trigger.maxAgeDays),
    })
  }
  if (isGroup(node)) {
    const parts = node.rules.map((child) => describeNode(child, context))
    if (node.operator === 'NOT') return t('bizdev_playbooks.rules.summary.not', 'not ({rules})', { rules: parts.join(', ') })
    const joined = joinWords(t, parts, node.operator === 'OR' ? 'or' : 'and')
    return parts.length > 1 ? `(${joined})` : joined
  }
  const rule = readAttributeRule(node)
  if (!rule) {
    const leaf = node as LeafNode
    return `${leaf.field} ${leaf.operator} ${JSON.stringify(leaf.value ?? leaf.valueField ?? '')}`
  }
  const label = attributeLabel(t, rule.attribute).toLowerCase()
  const operator = t(OPERATOR_LABELS[rule.operator].key, OPERATOR_LABELS[rule.operator].fallback)
  if (rule.attribute.kind === 'number') {
    if (rule.attribute.unitKey) return `${operator} ${rule.number ?? '…'} ${t(rule.attribute.unitKey, rule.attribute.unitFallback ?? '')}`
    return `${label} ${operator} ${rule.number ?? '…'}`
  }
  if (rule.attribute.kind === 'boolean') {
    return rule.flag
      ? t('bizdev_playbooks.rules.summary.isCustomer', 'already a customer')
      : t('bizdev_playbooks.rules.summary.notCustomer', 'not a customer yet')
  }
  if (rule.attribute.kind === 'fact') {
    return `${humanizeKey(rule.values[0] ?? '…')} ${operator}`
  }
  const values = rule.values.map((value) =>
    rule.attribute.id === 'company.country' ? context.countryLabel(value) : rule.attribute.fixedOptions ? optionLabel(t, value) : value,
  )
  const verb = rule.operator === 'IN' ? t('bizdev_playbooks.rules.summary.is', 'is') : operator
  return `${label} ${verb} ${joinWords(t, values, rule.operator === 'IN' ? 'or' : 'and')}`
}

function useTriggerOptions(): TriggerOption[] {
  const query = useQuery({
    queryKey: ['bizdev_playbooks', 'rule-builder', 'triggers'],
    queryFn: async () => {
      const data = await fetchCrudList<StrategyVersionListItem>('bizdev_playbooks/strategy-versions', { pageSize: 100 })
      return data?.items ?? []
    },
    staleTime: 60_000,
  })
  return React.useMemo(() => {
    const byKey = new Map<string, TriggerOption>()
    for (const version of query.data ?? []) {
      for (const trigger of version.triggers ?? []) {
        const key = normalizeTriggerKey(trigger.key)
        if (!byKey.has(key)) byKey.set(key, { key, label: trigger.label || humanizeKey(key), maxAgeDays: trigger.maxAgeDays })
      }
    }
    return Array.from(byKey.values())
  }, [query.data])
}

function Connector({ join }: { join: JoinOperator }) {
  const { t } = useBuilder()
  return (
    <div className="flex items-center gap-2 py-0.5 pl-4" aria-hidden="true">
      <span className="h-3 w-px bg-border" />
      <span className="rounded-full bg-muted px-2 py-0.5 text-overline font-semibold uppercase tracking-wide text-muted-foreground">
        {join === 'OR' ? t('bizdev_playbooks.rules.word.or', 'or') : t('bizdev_playbooks.rules.word.and', 'and')}
      </span>
    </div>
  )
}

function RowShell({ icon: Icon, children, onRemove }: { icon: LucideIcon; children: React.ReactNode; onRemove: () => void }) {
  const { t, disabled } = useBuilder()
  return (
    <div className="group/rule flex items-start gap-3 rounded-lg border border-border bg-card p-3 shadow-xs transition-shadow hover:shadow-sm">
      <span className="mt-1.5 inline-flex size-7 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
        <Icon className="size-4" aria-hidden="true" />
      </span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">{children}</div>
      <IconButton
        type="button"
        variant="ghost"
        size="sm"
        aria-label={t('bizdev_playbooks.rules.remove', 'Remove condition')}
        onClick={onRemove}
        disabled={disabled}
        className="mt-1 opacity-60 group-hover/rule:opacity-100"
      >
        <Trash2 className="size-4" aria-hidden="true" />
      </IconButton>
    </div>
  )
}

function AttributeSelect({ value, onChange }: { value: string; onChange: (next: string) => void }) {
  const { t, disabled } = useBuilder()
  const company = RULE_ATTRIBUTES.filter((attribute) => attribute.id.startsWith('company.') || attribute.kind === 'fact')
  const person = RULE_ATTRIBUTES.filter((attribute) => attribute.id.startsWith('person.'))
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger className="w-48" aria-label={t('bizdev_playbooks.rules.attribute', 'Attribute')}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          <SelectLabel>{t('bizdev_playbooks.rules.group.company', 'Company')}</SelectLabel>
          {company.map((attribute) => (
            <SelectItem key={attribute.id} value={attribute.id}>{attributeLabel(t, attribute)}</SelectItem>
          ))}
        </SelectGroup>
        <SelectGroup>
          <SelectLabel>{t('bizdev_playbooks.rules.group.person', 'Champion')}</SelectLabel>
          {person.map((attribute) => (
            <SelectItem key={attribute.id} value={attribute.id}>{attributeLabel(t, attribute)}</SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}

function AttributeRow({ rule, path }: { rule: AttributeRule; path: Path }) {
  const { t, disabled, countryOptions, update, remove } = useBuilder()
  const set = (patch: Partial<AttributeRule>) => update(path, buildAttributeLeaf({ ...rule, ...patch }))
  const { attribute } = rule
  const suggestions: SuggestionOption[] =
    attribute.id === 'company.country'
      ? countryOptions
      : (attribute.suggestions ?? []).map((value) => ({ value, label: attribute.fixedOptions ? optionLabel(t, value) : value }))
  return (
    <RowShell icon={attributeIcon(attribute)} onRemove={() => remove(path)}>
      <AttributeSelect value={attribute.id} onChange={(next) => update(path, defaultLeafFor(next))} />
      {attribute.kind !== 'boolean' ? (
        <Select value={rule.operator} onValueChange={(operator) => set({ operator })} disabled={disabled}>
          <SelectTrigger className="w-36" aria-label={t('bizdev_playbooks.rules.operator', 'Operator')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {OPERATORS_BY_KIND[attribute.kind].map((operator) => (
              <SelectItem key={operator} value={operator}>
                {t(OPERATOR_LABELS[operator].key, OPERATOR_LABELS[operator].fallback)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
      {attribute.kind === 'list' ? (
        <SuggestedTagsInput
          value={rule.values}
          onChange={(values) => set({ values })}
          suggestions={suggestions}
          allowCustomValues={!attribute.fixedOptions}
          disabled={disabled}
          placeholder={t('bizdev_playbooks.rules.valuesPlaceholder', 'Pick values…')}
        />
      ) : null}
      {attribute.kind === 'number' ? (
        <span className="inline-flex items-center gap-2">
          <Input
            type="number"
            min={0}
            className="w-28"
            value={rule.number ?? ''}
            disabled={disabled}
            aria-label={attributeLabel(t, attribute)}
            onChange={(event) => set({ number: event.target.value === '' ? null : Number(event.target.value) })}
          />
          {attribute.unitKey ? <span className="text-sm text-muted-foreground">{t(attribute.unitKey, attribute.unitFallback ?? '')}</span> : null}
        </span>
      ) : null}
      {attribute.kind === 'boolean' ? (
        <SegmentedControl
          value={rule.flag ? 'yes' : 'no'}
          onValueChange={(next) => set({ flag: next === 'yes' })}
          disabled={disabled}
          size="sm"
          aria-label={attributeLabel(t, attribute)}
        >
          <SegmentedControlItem value="yes">{t('bizdev_playbooks.rules.yes', 'Yes')}</SegmentedControlItem>
          <SegmentedControlItem value="no">{t('bizdev_playbooks.rules.no', 'No')}</SegmentedControlItem>
        </SegmentedControl>
      ) : null}
      {attribute.kind === 'fact' ? (
        <Input
          className="w-56"
          value={rule.values[0] ?? ''}
          disabled={disabled}
          placeholder={t('bizdev_playbooks.rules.factPlaceholder', 'Fact key, e.g. customs_brokerage')}
          aria-label={attributeLabel(t, attribute)}
          onChange={(event) => set({ values: [event.target.value.trim()] })}
        />
      ) : null}
    </RowShell>
  )
}

function TriggerRow({ rule, path }: { rule: TriggerRule; path: Path }) {
  const { t, disabled, triggerOptions, update, remove } = useBuilder()
  const options = triggerOptions.some((option) => option.key === rule.key)
    ? triggerOptions
    : [...triggerOptions, { key: rule.key, label: humanizeKey(rule.key), maxAgeDays: rule.maxAgeDays }]
  return (
    <RowShell icon={CalendarClock} onRemove={() => remove(path)}>
      <span className="text-sm font-medium text-foreground">{t('bizdev_playbooks.rules.trigger.prefix', 'Recent trigger')}</span>
      <Select
        value={rule.key}
        onValueChange={(key) => {
          const option = options.find((entry) => entry.key === key)
          update(path, buildTriggerGroup({ key, maxAgeDays: option?.maxAgeDays ?? rule.maxAgeDays }))
        }}
        disabled={disabled}
      >
        <SelectTrigger className="w-56" aria-label={t('bizdev_playbooks.rules.trigger.label', 'Trigger')}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.key} value={option.key}>{option.label}</SelectItem>
          ))}
        </SelectContent>
      </Select>
      <span className="text-sm text-muted-foreground">{t('bizdev_playbooks.rules.trigger.within', 'within the last')}</span>
      <Input
        type="number"
        min={1}
        className="w-24"
        value={rule.maxAgeDays}
        disabled={disabled}
        aria-label={t('bizdev_playbooks.rules.trigger.days', 'days')}
        onChange={(event) => update(path, buildTriggerGroup({ key: rule.key, maxAgeDays: Math.max(1, Number(event.target.value) || 1) }))}
      />
      <span className="text-sm text-muted-foreground">{t('bizdev_playbooks.rules.trigger.days', 'days')}</span>
    </RowShell>
  )
}

function RawRow({ node, path }: { node: ConditionNode; path: Path }) {
  const { t, remove } = useBuilder()
  return (
    <RowShell icon={Code2} onRemove={() => remove(path)}>
      <code className="min-w-0 truncate rounded bg-muted px-2 py-1 text-xs">{JSON.stringify(node)}</code>
      <span className="text-xs text-muted-foreground">{t('bizdev_playbooks.rules.raw', 'Advanced rule — edit it in JSON')}</span>
    </RowShell>
  )
}

function AddButtons({ path, nested }: { path: Path; nested: boolean }) {
  const { t, disabled, triggerOptions, append } = useBuilder()
  const firstTrigger = triggerOptions[0]
  return (
    <div className="flex flex-wrap gap-2 pt-1">
      <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={() => append(path, defaultLeafFor('company.industry'))}>
        <Plus className="size-4" aria-hidden="true" />
        {t('bizdev_playbooks.rules.add.condition', 'Condition')}
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled}
        onClick={() =>
          append(
            path,
            buildTriggerGroup({ key: firstTrigger?.key ?? 'trigger_new_coo', maxAgeDays: firstTrigger?.maxAgeDays ?? DEFAULT_TRIGGER_DAYS }),
          )
        }
      >
        <CalendarClock className="size-4" aria-hidden="true" />
        {t('bizdev_playbooks.rules.add.trigger', 'Recent trigger')}
      </Button>
      {!nested ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={disabled}
          onClick={() => append(path, { operator: 'OR', rules: [defaultLeafFor('company.industry')] })}
        >
          <Layers className="size-4" aria-hidden="true" />
          {t('bizdev_playbooks.rules.add.group', 'Group of alternatives')}
        </Button>
      ) : null}
    </div>
  )
}

function JoinToggle({ join, onChange }: { join: JoinOperator; onChange: (next: JoinOperator) => void }) {
  const { t, disabled } = useBuilder()
  return (
    <SegmentedControl
      value={join}
      onValueChange={(next) => onChange(next === 'OR' ? 'OR' : 'AND')}
      disabled={disabled}
      size="sm"
      aria-label={t('bizdev_playbooks.rules.join', 'How conditions combine')}
    >
      <SegmentedControlItem value="AND">{t('bizdev_playbooks.rules.all', 'all')}</SegmentedControlItem>
      <SegmentedControlItem value="OR">{t('bizdev_playbooks.rules.any', 'any')}</SegmentedControlItem>
    </SegmentedControl>
  )
}

function NodeRow({ node, path }: { node: ConditionNode; path: Path }) {
  const trigger = readTriggerRule(node)
  if (trigger) return <TriggerRow rule={trigger} path={path} />
  if (isGroup(node)) {
    if (node.operator === 'NOT' || path.length >= 2) return <RawRow node={node} path={path} />
    return <NestedGroup group={node} path={path} />
  }
  const rule = readAttributeRule(node)
  return rule ? <AttributeRow rule={rule} path={path} /> : <RawRow node={node} path={path} />
}

function RuleList({ group, path, nested }: { group: GroupNode; path: Path; nested: boolean }) {
  const join: JoinOperator = group.operator === 'OR' ? 'OR' : 'AND'
  return (
    <div>
      {group.rules.map((child, index) => (
        <React.Fragment key={index}>
          {index > 0 ? <Connector join={join} /> : null}
          <NodeRow node={child} path={[...path, index]} />
        </React.Fragment>
      ))}
      <AddButtons path={path} nested={nested} />
    </div>
  )
}

function NestedGroup({ group, path }: { group: GroupNode; path: Path }) {
  const { t, disabled, update, remove } = useBuilder()
  const join: JoinOperator = group.operator === 'OR' ? 'OR' : 'AND'
  return (
    <div className="rounded-lg border border-dashed border-border bg-muted/30 p-3">
      <div className="mb-2 flex items-center gap-2 text-sm">
        <Layers className="size-4 text-muted-foreground" aria-hidden="true" />
        <JoinToggle join={join} onChange={(next) => update(path, { ...group, operator: next })} />
        <span className="text-muted-foreground">{t('bizdev_playbooks.rules.groupSuffix', 'of these')}</span>
        <IconButton
          type="button"
          variant="ghost"
          size="sm"
          className="ml-auto"
          disabled={disabled}
          aria-label={t('bizdev_playbooks.rules.removeGroup', 'Remove group')}
          onClick={() => remove(path)}
        >
          <Trash2 className="size-4" aria-hidden="true" />
        </IconButton>
      </div>
      <RuleList group={group} path={path} nested />
    </div>
  )
}

export type HookRuleBuilderProps = {
  value: ConditionNode | null
  onChange: (next: ConditionNode | null) => void
  disabled?: boolean
  intent: 'use' | 'avoid'
}

export function HookRuleBuilder({ value, onChange, disabled = false, intent }: HookRuleBuilderProps) {
  const t = useT()
  const locale = useLocale()
  const countryOptions = useCountryOptions(locale, COUNTRY_CODES)
  const triggerOptions = useTriggerOptions()
  const root = ensureRootGroup(value)
  const rootJoin: JoinOperator = root.operator === 'OR' ? 'OR' : 'AND'

  const commit = React.useCallback((next: ConditionNode | null) => {
    if (next && isGroup(next) && next.operator !== 'NOT') onChange(pruneEmpty(next))
    else onChange(next)
  }, [onChange])

  const context = React.useMemo<BuilderContextValue>(() => ({
    t,
    disabled,
    countryOptions,
    triggerOptions,
    update: (path, next) => commit(replaceAt(root, path, next)),
    remove: (path) => commit(removeAt(root, path)),
    append: (path, child) => commit(appendAt(root, path, child)),
  }), [commit, countryOptions, disabled, root, t, triggerOptions])

  const countryLabel = React.useCallback(
    (code: string) => countryOptions.find((option) => option.value === code)?.label.replace(/ \([A-Z]{2}\)$/, '') ?? code,
    [countryOptions],
  )
  const triggerLabel = React.useCallback(
    (key: string) => triggerOptions.find((option) => option.key === key)?.label ?? humanizeKey(key),
    [triggerOptions],
  )
  const sentence = root.rules.length
    ? root.rules.map((child) => describeNode(child, { t, countryLabel, triggerLabel })).join(rootJoin === 'OR' ? ` ${t('bizdev_playbooks.rules.word.or', 'or')} ` : ' · ')
    : null
  const summary = sentence ? sentence.charAt(0).toUpperCase() + sentence.slice(1) : null

  return (
    <BuilderContext.Provider value={context}>
      <div className="space-y-3" data-testid={`bizdev-rule-builder-${intent}`}>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium text-foreground">
            {intent === 'use'
              ? t('bizdev_playbooks.rules.headUse', 'Use this hook when')
              : t('bizdev_playbooks.rules.headAvoid', 'Never use it when')}
          </span>
          <JoinToggle join={rootJoin} onChange={(next) => commit({ ...root, operator: next })} />
          <span className="text-muted-foreground">{t('bizdev_playbooks.rules.headSuffix', 'of these are true')}</span>
        </div>
        {summary ? (
          <div
            className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-sm ${
              intent === 'use' ? 'border-status-info-border bg-status-info-bg text-status-info-text' : 'border-status-warning-border bg-status-warning-bg text-status-warning-text'
            }`}
            data-testid={`bizdev-rule-summary-${intent}`}
          >
            <Sparkles className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{summary}</span>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            {intent === 'use'
              ? t('bizdev_playbooks.rules.emptyUse', 'No conditions yet — the hook would fit every prospect. Add at least one.')
              : t('bizdev_playbooks.rules.emptyAvoid', 'No exclusions. Add one to keep this hook away from the wrong prospects.')}
          </p>
        )}
        <RuleList group={root} path={[]} nested={false} />
      </div>
    </BuilderContext.Provider>
  )
}

