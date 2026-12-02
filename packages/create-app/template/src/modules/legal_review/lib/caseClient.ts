import {
  legalCaseDocumentItemSchema,
  legalCaseItemSchema,
  type LegalCaseDocumentItem,
  type LegalCaseItem,
  type LegalCaseStatus,
  type LegalMatterStage,
} from '../data/validators'

export type BadgeVariant = 'success' | 'warning' | 'error' | 'info' | 'neutral'
export type PickerOption = { value: string; label: string; description?: string }

export const LEGAL_CASES_PATH = '/backend/legal_review/cases'
export const LEGAL_CASES_API = '/api/legal_review/cases'
export const CALENDAR_PATH = '/backend/calendar'
export const PICKER_PAGE_SIZE = 20

export function casePath(caseId: string): string {
  return `${LEGAL_CASES_PATH}/${encodeURIComponent(caseId)}`
}

export function caseEditPath(caseId: string): string {
  return `${casePath(caseId)}/edit`
}

export function caseCreatePath(params: { clientCompanyId?: string | null; sourceInteractionId?: string | null } = {}): string {
  const search = new URLSearchParams()
  if (params.clientCompanyId) search.set('clientCompanyId', params.clientCompanyId)
  if (params.sourceInteractionId) search.set('sourceInteractionId', params.sourceInteractionId)
  const query = search.toString()
  return `${LEGAL_CASES_PATH}/create${query ? `?${query}` : ''}`
}

export function documentPath(documentId: string): string {
  return `/backend/documents/${encodeURIComponent(documentId)}`
}

export function companyPath(companyId: string): string {
  return `/backend/customers/companies-v2/${encodeURIComponent(companyId)}`
}

export function caseDocumentsApiPath(caseId: string): string {
  return `${LEGAL_CASES_API}/${encodeURIComponent(caseId)}/documents`
}

export function caseListApiPath(filters: { clientCompanyId?: string; sourceInteractionId?: string; id?: string; pageSize?: number }): string {
  const params = new URLSearchParams({ page: '1', pageSize: String(filters.pageSize ?? 50) })
  if (filters.id) params.set('id', filters.id)
  if (filters.clientCompanyId) params.set('clientCompanyId', filters.clientCompanyId)
  if (filters.sourceInteractionId) params.set('sourceInteractionId', filters.sourceInteractionId)
  return `${LEGAL_CASES_API}?${params.toString()}`
}

export function caseStatusVariant(status: LegalCaseStatus): BadgeVariant {
  if (status === 'in_review') return 'warning'
  if (status === 'in_progress') return 'info'
  if (status === 'closed') return 'success'
  return 'neutral'
}

export function matterStageVariant(stage: LegalMatterStage): BadgeVariant {
  if (stage === 'review') return 'warning'
  if (stage === 'released' || stage === 'signing') return 'success'
  return 'neutral'
}

function readItems(payload: unknown): unknown[] {
  if (!payload || typeof payload !== 'object') return []
  const items = (payload as { items?: unknown }).items
  return Array.isArray(items) ? items : []
}

function readText(record: Record<string, unknown>, ...keys: string[]): string | null {
  for (const key of keys) {
    const value = record[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return null
}

export function readCaseItems(payload: unknown): LegalCaseItem[] {
  return readItems(payload).flatMap((entry) => {
    const parsed = legalCaseItemSchema.safeParse(entry)
    return parsed.success ? [parsed.data] : []
  })
}

export function readCaseDocuments(payload: unknown): LegalCaseDocumentItem[] {
  return readItems(payload).flatMap((entry) => {
    const parsed = legalCaseDocumentItemSchema.safeParse(entry)
    return parsed.success ? [parsed.data] : []
  })
}

/** CRM companies (`/api/customers/companies`) as picker options keyed by id. */
export function readCompanyOptions(payload: unknown): PickerOption[] {
  return readItems(payload).flatMap((entry) => {
    if (!entry || typeof entry !== 'object') return []
    const record = entry as Record<string, unknown>
    const id = readText(record, 'id')
    const label = readText(record, 'display_name', 'displayName')
    return id && label ? [{ value: id, label }] : []
  })
}

/** Documents (`/api/documents`) as picker options keyed by id. */
export function readDocumentOptions(payload: unknown): PickerOption[] {
  return readItems(payload).flatMap((entry) => {
    if (!entry || typeof entry !== 'object') return []
    const record = entry as Record<string, unknown>
    const id = readText(record, 'id')
    const label = readText(record, 'title')
    return id && label ? [{ value: id, label }] : []
  })
}

/** Auth users (`/api/auth/users`) as picker options keyed by id. */
export function readUserOptions(payload: unknown): PickerOption[] {
  return readItems(payload).flatMap((entry) => {
    if (!entry || typeof entry !== 'object') return []
    const record = entry as Record<string, unknown>
    const id = readText(record, 'id')
    if (!id) return []
    return [{ value: id, label: readText(record, 'name', 'display_name', 'displayName', 'email') ?? id }]
  })
}

export function companySearchPath(query: string): string {
  const params = new URLSearchParams({ page: '1', pageSize: String(PICKER_PAGE_SIZE), sortField: 'display_name', sortDir: 'asc' })
  if (query.trim()) params.set('search', query.trim())
  return `/api/customers/companies?${params.toString()}`
}

export function documentSearchPath(query: string): string {
  const params = new URLSearchParams({ page: '1', pageSize: String(PICKER_PAGE_SIZE) })
  if (query.trim()) params.set('search', query.trim())
  return `/api/documents?${params.toString()}`
}

export function userSearchPath(query: string): string {
  const params = new URLSearchParams({ page: '1', pageSize: String(PICKER_PAGE_SIZE) })
  if (query.trim()) params.set('search', query.trim())
  return `/api/auth/users?${params.toString()}`
}

/**
 * The document "Open review" should land on: the first one still waiting for a
 * review, else the first one with open findings, else the first attached.
 */
export function pickReviewDocument(documents: readonly LegalCaseDocumentItem[]): LegalCaseDocumentItem | null {
  return (
    documents.find((document) => document.stage === 'requested') ??
    documents.find((document) => document.openFindings.blocking + document.openFindings.warning > 0) ??
    documents[0] ??
    null
  )
}

export type StartReviewOutcome = 'started' | 'already_running' | 'not_started'

export function readStartReviewOutcome(payload: unknown): StartReviewOutcome {
  if (!payload || typeof payload !== 'object') return 'not_started'
  const record = payload as { started?: unknown; reason?: unknown }
  if (record.started === true) return 'started'
  return record.reason === 'already_running' ? 'already_running' : 'not_started'
}

export type CaseMeeting = { id: string; title: string | null; interactionType: string; scheduledAt: string | null }

export function readCaseMeeting(payload: unknown): CaseMeeting | null {
  if (!payload || typeof payload !== 'object') return null
  const meeting = (payload as { meeting?: unknown }).meeting
  if (!meeting || typeof meeting !== 'object') return null
  const record = meeting as Record<string, unknown>
  if (typeof record.id !== 'string' || typeof record.interactionType !== 'string') return null
  return {
    id: record.id,
    title: typeof record.title === 'string' ? record.title : null,
    interactionType: record.interactionType,
    scheduledAt: typeof record.scheduledAt === 'string' ? record.scheduledAt : null,
  }
}
