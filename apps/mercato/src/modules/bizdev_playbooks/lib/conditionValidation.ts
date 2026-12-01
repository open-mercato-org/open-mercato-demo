import {
  isSafeExpression,
  validateConditionExpressionForApi,
} from '@open-mercato/core/modules/business_rules/lib/payload-validation'
import type { ConditionNode } from '../data/validators'

export type ConditionValidationIssue = {
  field: 'useWhen' | 'dontUseWhen'
  errors: string[]
}

export function validateHookCondition(
  field: ConditionValidationIssue['field'],
  node: ConditionNode | null | undefined,
): ConditionValidationIssue | null {
  if (node === null || node === undefined) return null
  if (!isSafeExpression(node)) return { field, errors: ['bizdev_playbooks.errors.conditionUnsafe'] }
  const result = validateConditionExpressionForApi(node)
  if (result.valid) return null
  return { field, errors: result.errors && result.errors.length ? result.errors : [result.error ?? 'invalid'] }
}
