import type { AuthPrincipalService } from '@open-mercato/shared/lib/auth/principal-service'
import {
  LEGAL_CASE_STATUSES,
  LEGAL_PRACTICE_AREAS,
  type LegalCaseItem,
  type LegalCaseStatus,
  type LegalPracticeArea,
} from '../data/validators'

type Scope = { tenantId: string; organizationId: string }
type ServiceContainer = { resolve: (name: string) => unknown }

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null
}

function readIso(value: unknown): string | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString()
  if (typeof value === 'string' && value.length > 0) {
    const parsed = new Date(value)
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString()
  }
  return null
}

function pick(item: Record<string, unknown>, snake: string, camel: string): unknown {
  return item[snake] !== undefined ? item[snake] : item[camel]
}

export function normalizeLegalCaseStatus(value: unknown): LegalCaseStatus {
  return typeof value === 'string' && (LEGAL_CASE_STATUSES as readonly string[]).includes(value)
    ? (value as LegalCaseStatus)
    : 'intake'
}

export function normalizePracticeArea(value: unknown): LegalPracticeArea {
  return typeof value === 'string' && (LEGAL_PRACTICE_AREAS as readonly string[]).includes(value)
    ? (value as LegalPracticeArea)
    : 'other'
}

/** Maps a query-engine row (snake_case) or an entity-shaped object to the API item. */
export function toLegalCaseItem(item: Record<string, unknown>): LegalCaseItem {
  return {
    id: String(item.id),
    reference: readString(item.reference) ?? '',
    title: readString(item.title) ?? '',
    description: readString(item.description),
    clientCompanyId: String(pick(item, 'client_company_id', 'clientCompanyId')),
    clientName: readString(pick(item, 'client_name', 'clientName')) ?? '',
    responsibleUserId: readString(pick(item, 'responsible_user_id', 'responsibleUserId')),
    responsibleLabel: null,
    practiceArea: normalizePracticeArea(pick(item, 'practice_area', 'practiceArea')),
    status: normalizeLegalCaseStatus(item.status),
    sourceInteractionId: readString(pick(item, 'source_interaction_id', 'sourceInteractionId')),
    dueAt: readIso(pick(item, 'due_at', 'dueAt')),
    organizationId: String(pick(item, 'organization_id', 'organizationId')),
    createdAt: readIso(pick(item, 'created_at', 'createdAt')),
    updatedAt: readIso(pick(item, 'updated_at', 'updatedAt')),
  }
}

/** Adds the responsible lawyer's display name, resolved server-side. */
export async function applyResponsibleLabels(
  container: ServiceContainer,
  scope: Scope,
  items: LegalCaseItem[],
): Promise<LegalCaseItem[]> {
  const userIds = Array.from(
    new Set(items.map((item) => item.responsibleUserId).filter((value): value is string => Boolean(value))),
  )
  if (userIds.length === 0) return items
  let service: Pick<AuthPrincipalService, 'resolveLabels'> | null = null
  try {
    const resolved = container.resolve('authPrincipalService') as Partial<AuthPrincipalService> | null
    service = resolved && typeof resolved.resolveLabels === 'function'
      ? (resolved as Pick<AuthPrincipalService, 'resolveLabels'>)
      : null
  } catch {
    service = null
  }
  if (!service) return items
  const labels = await service.resolveLabels({ type: 'user', ids: userIds, scope })
  const byId = new Map(labels.map((entry) => [entry.id, readString(entry.label)]))
  return items.map((item) => ({
    ...item,
    responsibleLabel: item.responsibleUserId ? byId.get(item.responsibleUserId) ?? null : null,
  }))
}

/** `LC-<year>-<nnn>` reference suggested for a new case. */
export function buildDefaultCaseReference(now: Date, random: () => number = Math.random): string {
  return `LC-${now.getFullYear()}-${String(100 + Math.floor(random() * 900))}`
}

/** Matter reference for the n-th document of a case, e.g. `LC-2026-014-D2`. */
export function buildCaseMatterReference(caseReference: string, position: number): string {
  return `${caseReference}-D${Math.max(1, position)}`.slice(0, 64)
}
