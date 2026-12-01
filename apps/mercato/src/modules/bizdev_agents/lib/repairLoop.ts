import { AGENT_BUDGETS } from '../data/constants'
import type { DraftValidation } from './drafting'

export type DraftOutcome =
  | { action: 'create'; draft: { subject: string | null; body: string; factsUsed: string[] } }
  | { action: 'repair'; message: string }
  | { action: 'fail'; message: string }

export function decideDraftOutcome(attempt: number, validation: DraftValidation): DraftOutcome {
  if (validation.ok) return { action: 'create', draft: validation.draft }
  if (attempt <= AGENT_BUDGETS.drafter.repairs) return { action: 'repair', message: validation.message }
  return { action: 'fail', message: validation.message }
}

export function draftFailedMessage(reason: string): string {
  return `Draft failed: ${reason}`
}
