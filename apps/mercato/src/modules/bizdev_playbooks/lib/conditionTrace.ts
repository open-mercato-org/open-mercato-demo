import {
  evaluateExpression,
  type ConditionExpression,
  type EvaluationContext,
} from '@open-mercato/core/modules/business_rules/lib/expression-evaluator'
import { getNestedValue } from '@open-mercato/core/modules/business_rules/lib/value-resolver'
import type { ConditionLeaf, ConditionNode } from '../data/validators'
import { isConditionGroup, isEmptyCondition } from './hookRules'

export type LeafTrace = {
  field: string
  operator: string
  expected: unknown
  actual: unknown
  passed: boolean
}

export type ConditionEvaluation = {
  result: boolean
  leaves: LeafTrace[]
}

function toEngineExpression(node: ConditionNode): ConditionExpression {
  return node as unknown as ConditionExpression
}

export function evaluateCondition(node: ConditionNode, data: Record<string, unknown>, context: EvaluationContext): boolean {
  try {
    return evaluateExpression(toEngineExpression(node), data, context)
  } catch {
    return false
  }
}

function traceLeaf(leaf: ConditionLeaf, data: Record<string, unknown>, context: EvaluationContext): LeafTrace {
  return {
    field: leaf.field,
    operator: leaf.operator,
    expected: leaf.valueField ? getNestedValue(data, leaf.valueField) : leaf.value ?? null,
    actual: getNestedValue(data, leaf.field) ?? null,
    passed: evaluateCondition(leaf, data, context),
  }
}

export function collectLeafTraces(
  node: ConditionNode | null | undefined,
  data: Record<string, unknown>,
  context: EvaluationContext,
): LeafTrace[] {
  if (!node) return []
  if (!isConditionGroup(node)) return [traceLeaf(node, data, context)]
  return node.rules.flatMap((rule) => collectLeafTraces(rule, data, context))
}

export function recombineFromLeaves(node: ConditionNode, leaves: readonly LeafTrace[]): boolean {
  let cursor = 0
  const walk = (current: ConditionNode): boolean => {
    if (!isConditionGroup(current)) {
      const leaf = leaves[cursor]
      cursor += 1
      return leaf ? leaf.passed : false
    }
    const results = current.rules.map((rule) => walk(rule))
    if (results.length === 0) return true
    if (current.operator === 'AND') return results.every(Boolean)
    if (current.operator === 'OR') return results.some(Boolean)
    return !results.every(Boolean)
  }
  return walk(node)
}

export function traceCondition(
  node: ConditionNode | null | undefined,
  data: Record<string, unknown>,
  context: EvaluationContext,
): ConditionEvaluation {
  if (!node || isEmptyCondition(node)) return { result: false, leaves: [] }
  return {
    result: evaluateCondition(node, data, context),
    leaves: collectLeafTraces(node, data, context),
  }
}
