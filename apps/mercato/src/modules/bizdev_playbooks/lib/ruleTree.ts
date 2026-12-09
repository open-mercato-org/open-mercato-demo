import type { ConditionNode } from '../data/validators'
import { INDUSTRY_SUGGESTIONS, SEAT_SUGGESTIONS, SENIORITY_OPTIONS, WARMTH_OPTIONS } from './vocabulary'

export type GroupNode = { operator: 'AND' | 'OR' | 'NOT'; rules: ConditionNode[] }
export type LeafNode = { field: string; operator: string; value?: unknown; valueField?: string }
export type JoinOperator = 'AND' | 'OR'

export type AttributeKind = 'list' | 'number' | 'boolean' | 'fact'

export type AttributeDefinition = {
  id: string
  kind: AttributeKind
  labelKey: string
  fallback: string
  suggestions?: readonly string[]
  fixedOptions?: boolean
  unitKey?: string
  unitFallback?: string
}

export const RULE_ATTRIBUTES: readonly AttributeDefinition[] = [
  { id: 'company.industry', kind: 'list', labelKey: 'bizdev_playbooks.rules.attr.industry', fallback: 'Industry', suggestions: INDUSTRY_SUGGESTIONS },
  { id: 'company.country', kind: 'list', labelKey: 'bizdev_playbooks.rules.attr.country', fallback: 'HQ country' },
  {
    id: 'company.headcount',
    kind: 'number',
    labelKey: 'bizdev_playbooks.rules.attr.headcount',
    fallback: 'Employees',
    unitKey: 'bizdev_playbooks.rules.unit.employees',
    unitFallback: 'employees',
  },
  { id: 'company.isCustomer', kind: 'boolean', labelKey: 'bizdev_playbooks.rules.attr.isCustomer', fallback: 'Existing customer' },
  { id: 'person.seat', kind: 'list', labelKey: 'bizdev_playbooks.rules.attr.seat', fallback: 'Champion seat', suggestions: SEAT_SUGGESTIONS },
  { id: 'person.seniority', kind: 'list', labelKey: 'bizdev_playbooks.rules.attr.seniority', fallback: 'Seniority', suggestions: SENIORITY_OPTIONS, fixedOptions: true },
  { id: 'person.warmthLevel', kind: 'list', labelKey: 'bizdev_playbooks.rules.attr.warmth', fallback: 'Relationship warmth', suggestions: WARMTH_OPTIONS, fixedOptions: true },
  { id: 'factKeys', kind: 'fact', labelKey: 'bizdev_playbooks.rules.attr.fact', fallback: 'Researched fact' },
]

export const OPERATORS_BY_KIND: Record<AttributeKind, readonly string[]> = {
  list: ['IN', 'NOT_IN'],
  number: ['>=', '<=', '>', '<', '='],
  boolean: ['='],
  fact: ['CONTAINS', 'NOT_CONTAINS'],
}

export function findAttribute(field: string): AttributeDefinition | null {
  return RULE_ATTRIBUTES.find((attribute) => attribute.id === field) ?? null
}

export function isGroup(node: ConditionNode): node is GroupNode {
  return Array.isArray((node as GroupNode).rules)
}

export function asStringList(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
  if (typeof value === 'string' && value.trim()) return [value]
  return []
}

export type AttributeRule = {
  attribute: AttributeDefinition
  operator: string
  values: string[]
  number: number | null
  flag: boolean
}

export function readAttributeRule(node: ConditionNode): AttributeRule | null {
  if (isGroup(node)) return null
  const leaf = node as LeafNode
  if (leaf.valueField) return null
  const attribute = findAttribute(leaf.field)
  if (!attribute) return null
  let operator = leaf.operator
  if (attribute.kind === 'list') {
    if (operator === '=') operator = 'IN'
    if (operator === '!=') operator = 'NOT_IN'
  }
  if (!OPERATORS_BY_KIND[attribute.kind].includes(operator)) return null
  return {
    attribute,
    operator,
    values: asStringList(leaf.value),
    number: typeof leaf.value === 'number' && Number.isFinite(leaf.value) ? leaf.value : null,
    flag: leaf.value === true,
  }
}

export function buildAttributeLeaf(rule: AttributeRule): LeafNode {
  const { attribute, operator } = rule
  if (attribute.kind === 'list') return { field: attribute.id, operator, value: rule.values }
  if (attribute.kind === 'number') return { field: attribute.id, operator, value: rule.number ?? 0 }
  if (attribute.kind === 'boolean') return { field: attribute.id, operator: '=', value: rule.flag }
  return { field: attribute.id, operator, value: rule.values[0] ?? '' }
}

export function defaultLeafFor(attributeId: string): LeafNode {
  const attribute = findAttribute(attributeId) ?? RULE_ATTRIBUTES[0]
  return buildAttributeLeaf({ attribute, operator: OPERATORS_BY_KIND[attribute.kind][0], values: [], number: null, flag: true })
}

export type TriggerRule = { key: string; maxAgeDays: number }

export function readTriggerRule(node: ConditionNode): TriggerRule | null {
  if (!isGroup(node) || node.operator !== 'AND' || node.rules.length !== 2) return null
  const [first, second] = node.rules
  if (isGroup(first) || isGroup(second)) return null
  const contains = first as LeafNode
  const age = second as LeafNode
  if (contains.field !== 'triggerKeys' || contains.operator !== 'CONTAINS' || typeof contains.value !== 'string') return null
  if (age.field !== `triggers.${contains.value}.ageDays` || age.operator !== '<=' || typeof age.value !== 'number') return null
  return { key: contains.value, maxAgeDays: age.value }
}

export function buildTriggerGroup(rule: TriggerRule): GroupNode {
  const key = normalizeTriggerKey(rule.key)
  return {
    operator: 'AND',
    rules: [
      { field: 'triggerKeys', operator: 'CONTAINS', value: key },
      { field: `triggers.${key}.ageDays`, operator: '<=', value: rule.maxAgeDays },
    ],
  }
}

export function normalizeTriggerKey(key: string): string {
  return key.trim().replace(/:/g, '_')
}

export function humanizeKey(key: string): string {
  const text = key.replace(/^trigger[_:]/, '').replace(/[_:.]+/g, ' ').trim()
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : key
}

export type Path = readonly number[]

function mapAt(node: ConditionNode, path: Path, update: (target: ConditionNode) => ConditionNode | null): ConditionNode | null {
  if (path.length === 0) return update(node)
  if (!isGroup(node)) return node
  const [head, ...rest] = path
  const rules = node.rules
    .map((child, index) => (index === head ? mapAt(child, rest, update) : child))
    .filter((child): child is ConditionNode => child !== null)
  return { ...node, rules }
}

export function replaceAt(root: ConditionNode, path: Path, next: ConditionNode): ConditionNode {
  return mapAt(root, path, () => next) ?? root
}

export function removeAt(root: ConditionNode, path: Path): ConditionNode | null {
  if (path.length === 0) return null
  return mapAt(root, path, () => null)
}

export function appendAt(root: ConditionNode, path: Path, child: ConditionNode): ConditionNode {
  return (
    mapAt(root, path, (target) => (isGroup(target) ? { ...target, rules: [...target.rules, child] } : target)) ?? root
  )
}

export function ensureRootGroup(node: ConditionNode | null): GroupNode {
  if (!node) return { operator: 'AND', rules: [] }
  if (isGroup(node) && node.operator !== 'NOT' && !readTriggerRule(node)) return node
  return { operator: 'AND', rules: [node] }
}

export function pruneEmpty(node: GroupNode): ConditionNode | null {
  return node.rules.length === 0 ? null : node
}
