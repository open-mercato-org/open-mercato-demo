import type { TranslateFn } from '@open-mercato/shared/lib/i18n/context'
import { findAttribute, humanizeKey } from '../../bizdev_playbooks/lib/ruleTree'

export type MatchLeaf = {
  field: string
  operator: string
  expected: unknown
  actual: unknown
  passed: boolean
}

export type MatchPhrase = { text: string; detail: string | null }

const NUMBER_OPERATORS: Record<string, { key: string; fallback: string }> = {
  '>': { key: 'outreach.match.op.gt', fallback: 'more than' },
  '>=': { key: 'outreach.match.op.gte', fallback: 'at least' },
  '<': { key: 'outreach.match.op.lt', fallback: 'less than' },
  '<=': { key: 'outreach.match.op.lte', fallback: 'at most' },
  '=': { key: 'outreach.match.op.eq', fallback: 'exactly' },
}

const TRIGGER_AGE_PATTERN = /^triggers\.([^.]+)\.ageDays$/

export function formatTraceValue(value: unknown): string {
  if (value === null || value === undefined) return '—'
  if (Array.isArray(value)) return value.map((entry) => formatTraceValue(entry)).join(', ')
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

function capitalize(text: string): string {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text
}

function toList(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((entry) => entry !== null && entry !== undefined).map((entry) => String(entry))
  if (value === null || value === undefined || value === '') return []
  return [String(value)]
}

function joinWords(t: TranslateFn, values: string[], join: 'or' | 'and'): string {
  if (values.length <= 1) return values[0] ?? '—'
  const word = join === 'or' ? t('outreach.match.word.or', 'or') : t('outreach.match.word.and', 'and')
  return `${values.slice(0, -1).join(', ')} ${word} ${values[values.length - 1]}`
}

function triggerName(t: TranslateFn, key: string): string {
  const bare = key.replace(/^trigger[_:]/, '')
  return t(`prospects.triggers.${bare}`, humanizeKey(bare))
}

function foundDetail(t: TranslateFn, actual: unknown): string {
  if (actual === null || actual === undefined || actual === '') return t('outreach.match.notFound', 'not found yet')
  return t('outreach.match.found', 'found: {value}', { value: formatTraceValue(actual) })
}

function rawPhrase(leaf: MatchLeaf): MatchPhrase {
  return { text: `${leaf.field} ${leaf.operator} ${formatTraceValue(leaf.expected)}`, detail: `(${formatTraceValue(leaf.actual)})` }
}

export function describeMatchLeaf(t: TranslateFn, leaf: MatchLeaf): MatchPhrase {
  const ageMatch = TRIGGER_AGE_PATTERN.exec(leaf.field)
  if (ageMatch && typeof leaf.expected === 'number') {
    const trigger = triggerName(t, ageMatch[1])
    const detail =
      typeof leaf.actual === 'number'
        ? t('outreach.match.daysAgo', '{count} days ago', { count: leaf.actual })
        : t('outreach.match.notFound', 'not found yet')
    if (leaf.operator === '<=' || leaf.operator === '<') {
      return { text: t('outreach.match.triggerRecent', '{trigger} in the last {days} days', { trigger, days: leaf.expected }), detail }
    }
    return rawPhrase(leaf)
  }
  if (leaf.field === 'triggerKeys') {
    const trigger = triggerName(t, formatTraceValue(leaf.expected))
    if (leaf.operator === 'CONTAINS') return { text: t('outreach.match.signal', 'Signal: {trigger}', { trigger }), detail: null }
    if (leaf.operator === 'NOT_CONTAINS') return { text: t('outreach.match.noSignal', 'No signal: {trigger}', { trigger }), detail: null }
    return rawPhrase(leaf)
  }
  const attribute = findAttribute(leaf.field)
  if (!attribute) return rawPhrase(leaf)
  const label = t(attribute.labelKey, attribute.fallback)
  if (attribute.kind === 'boolean') {
    if (leaf.operator !== '=' || typeof leaf.expected !== 'boolean') return rawPhrase(leaf)
    return {
      text: leaf.expected
        ? t('outreach.match.isCustomer', 'Already a customer')
        : t('outreach.match.notCustomer', 'Not a customer yet'),
      detail: null,
    }
  }
  if (attribute.kind === 'fact') {
    const fact = humanizeKey(formatTraceValue(leaf.expected))
    if (leaf.operator === 'CONTAINS') return { text: t('outreach.match.factFound', 'Research found: {fact}', { fact }), detail: null }
    if (leaf.operator === 'NOT_CONTAINS') return { text: t('outreach.match.factMissing', 'Research has not found: {fact}', { fact }), detail: null }
    return rawPhrase(leaf)
  }
  if (attribute.kind === 'number') {
    const operator = NUMBER_OPERATORS[leaf.operator]
    if (!operator || typeof leaf.expected !== 'number') return rawPhrase(leaf)
    const opWord = t(operator.key, operator.fallback)
    const text = attribute.unitKey
      ? capitalize(`${opWord} ${leaf.expected} ${t(attribute.unitKey, attribute.unitFallback ?? '')}`.trim())
      : `${label} ${opWord} ${leaf.expected}`
    return { text, detail: foundDetail(t, leaf.actual) }
  }
  const values = toList(leaf.expected).map((value) =>
    attribute.fixedOptions ? t(`bizdev_playbooks.rules.option.${value}`, humanizeKey(value)) : value,
  )
  if (leaf.operator === 'IN' || leaf.operator === '=') {
    return { text: t('outreach.match.listIs', '{label} is {values}', { label, values: joinWords(t, values, 'or') }), detail: foundDetail(t, leaf.actual) }
  }
  if (leaf.operator === 'NOT_IN' || leaf.operator === '!=') {
    return { text: t('outreach.match.listIsNot', '{label} is not {values}', { label, values: joinWords(t, values, 'or') }), detail: foundDetail(t, leaf.actual) }
  }
  return rawPhrase(leaf)
}

export function factKeyName(t: TranslateFn, key: string): string {
  if (key.startsWith('trigger:') || key.startsWith('trigger_')) return triggerName(t, key)
  return t(`prospects.facts.keys.${key}`, humanizeKey(key))
}
