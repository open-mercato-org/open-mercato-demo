import type { ConditionNode, ConditionGroup, PublishedFigure } from '../data/validators'
import { canonicalJson } from './versionContent'

export const TEMPLATE_PLACEHOLDER_PATTERN = /\{\{\s*([^{}]+?)\s*\}\}/g
const ALLOWED_STATIC_PLACEHOLDERS = new Set(['person.firstName', 'company.name'])
const KEYED_PLACEHOLDER_PATTERN = /^(fact|figure)\.([A-Za-z0-9_:]+)$/

export const LIVE_FROZEN_FIELDS = ['useWhen', 'dontUseWhen', 'publishedFigures'] as const
export type LiveFrozenField = (typeof LIVE_FROZEN_FIELDS)[number]

export type TemplatePlaceholders = {
  figureKeys: string[]
  factKeys: string[]
  unknown: string[]
}

export function isConditionGroup(node: ConditionNode): node is ConditionGroup {
  return Array.isArray((node as ConditionGroup).rules)
}

export function isEmptyCondition(node: ConditionNode | null | undefined): boolean {
  if (!node) return true
  if (!isConditionGroup(node)) return false
  return node.rules.every((rule) => isEmptyCondition(rule))
}

export function extractTemplatePlaceholders(template: string | null | undefined): TemplatePlaceholders {
  const figureKeys = new Set<string>()
  const factKeys = new Set<string>()
  const unknown = new Set<string>()
  if (!template) return { figureKeys: [], factKeys: [], unknown: [] }
  for (const match of template.matchAll(TEMPLATE_PLACEHOLDER_PATTERN)) {
    const token = match[1].trim()
    if (ALLOWED_STATIC_PLACEHOLDERS.has(token)) continue
    const keyed = KEYED_PLACEHOLDER_PATTERN.exec(token)
    if (keyed?.[1] === 'figure') figureKeys.add(keyed[2])
    else if (keyed?.[1] === 'fact') factKeys.add(keyed[2])
    else unknown.add(token)
  }
  return { figureKeys: [...figureKeys], factKeys: [...factKeys], unknown: [...unknown] }
}

export type HookLiveCandidate = {
  publishedCaseUrl?: string | null
  publishedFigures?: readonly PublishedFigure[] | null
  messageTemplate?: string | null
  channels?: readonly string[] | null
  useWhen?: ConditionNode | null
}

export function collectGoLiveIssues(hook: HookLiveCandidate): string[] {
  const missing: string[] = []
  if (!hook.publishedCaseUrl || !hook.publishedCaseUrl.trim()) missing.push('published_case_url')
  const figures = hook.publishedFigures ?? []
  if (figures.length === 0) missing.push('published_figures')
  if (isEmptyCondition(hook.useWhen)) missing.push('use_when')
  if (!hook.channels || hook.channels.length === 0) missing.push('channels')
  const template = hook.messageTemplate ?? ''
  if (!template.trim()) {
    missing.push('message_template')
    return missing
  }
  const placeholders = extractTemplatePlaceholders(template)
  const figureKeys = new Set(figures.map((figure) => figure.key))
  for (const key of placeholders.figureKeys) {
    if (!figureKeys.has(key)) missing.push(`template_figure:${key}`)
  }
  for (const token of placeholders.unknown) missing.push(`template_placeholder:${token}`)
  return missing
}

export type FrozenFieldSnapshot = {
  useWhen?: ConditionNode | null
  dontUseWhen?: ConditionNode | null
  publishedFigures?: readonly PublishedFigure[] | null
}

function normalizeFigures(figures: readonly PublishedFigure[] | null | undefined): PublishedFigure[] {
  return (figures ?? []).map((figure) => ({
    key: figure.key,
    label: figure.label,
    value: normalizeFigureValue(figure.value),
    unit: figure.unit ?? null,
  }))
}

export function normalizeFigureValue(value: string): string {
  return value.trim().replace(/\s+/g, '').replace(/[−–—]/g, '-')
}

export function changedFrozenFields(existing: FrozenFieldSnapshot, patch: FrozenFieldSnapshot): LiveFrozenField[] {
  const changed: LiveFrozenField[] = []
  if (patch.useWhen !== undefined && canonicalJson(patch.useWhen) !== canonicalJson(existing.useWhen ?? null)) {
    changed.push('useWhen')
  }
  if (patch.dontUseWhen !== undefined && canonicalJson(patch.dontUseWhen) !== canonicalJson(existing.dontUseWhen ?? null)) {
    changed.push('dontUseWhen')
  }
  if (
    patch.publishedFigures !== undefined &&
    canonicalJson(normalizeFigures(patch.publishedFigures)) !== canonicalJson(normalizeFigures(existing.publishedFigures))
  ) {
    changed.push('publishedFigures')
  }
  return changed
}

export function formatFigure(figure: Pick<PublishedFigure, 'value' | 'unit'>): string {
  const unit = figure.unit?.trim() ?? ''
  if (!unit) return figure.value
  return /^[A-Za-z]/.test(unit) ? `${figure.value} ${unit}` : `${figure.value}${unit}`
}

export function renderTemplatePreview(
  template: string,
  values: { firstName?: string; companyName?: string; figures?: readonly PublishedFigure[]; facts?: Record<string, string> },
): string {
  const figures = new Map((values.figures ?? []).map((figure) => [figure.key, formatFigure(figure)]))
  return template.replace(TEMPLATE_PLACEHOLDER_PATTERN, (raw, token: string) => {
    const name = token.trim()
    if (name === 'person.firstName') return values.firstName ?? raw
    if (name === 'company.name') return values.companyName ?? raw
    const keyed = KEYED_PLACEHOLDER_PATTERN.exec(name)
    if (keyed?.[1] === 'figure') return figures.get(keyed[2]) ?? raw
    if (keyed?.[1] === 'fact') return values.facts?.[keyed[2]] ?? raw
    return raw
  })
}
