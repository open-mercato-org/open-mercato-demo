import { expect, request as playwrightRequest, type APIRequestContext } from '@playwright/test'
import { apiRequest, getAuthToken } from '@open-mercato/core/helpers/integration/api'
import { readJsonSafe } from '@open-mercato/core/helpers/integration/generalFixtures'

export const CASES_PATH = '/api/legal_review/cases'
export const MATTERS_PATH = '/api/legal_review/matters'
export const INTERACTIONS_PATH = '/api/customers/interactions'
export const COMPANIES_PATH = '/api/customers/companies'

export type CaseItem = {
  id: string
  reference: string
  title: string
  clientCompanyId: string
  clientName: string
  status: string
  practiceArea: string
  sourceInteractionId: string | null
  updatedAt: string | null
}

export type CaseList = { items?: CaseItem[]; total?: number }

export function uniqueStamp(): string {
  return `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`
}

async function readId(response: Awaited<ReturnType<typeof apiRequest>>, label: string): Promise<string> {
  const body = await readJsonSafe<{ id?: string; entityId?: string }>(response)
  const id = body?.id ?? body?.entityId
  expect(typeof id, `${label} response should include an id`).toBe('string')
  return id as string
}

export async function createCompany(
  request: APIRequestContext,
  token: string,
  displayName: string,
  registry?: CleanupRegistry,
): Promise<string> {
  const response = await apiRequest(request, 'POST', COMPANIES_PATH, { token, data: { displayName } })
  expect(response.status(), 'POST company should return 201').toBe(201)
  const id = await readId(response, 'company')
  registry?.companyIds.push(id)
  return id
}

export async function createDocument(
  request: APIRequestContext,
  token: string,
  title: string,
  registry?: CleanupRegistry,
): Promise<string> {
  const response = await apiRequest(request, 'POST', '/api/documents', { token, data: { title, folderId: null } })
  expect(response.status(), 'POST /api/documents should return 201').toBe(201)
  const id = await readId(response, 'document')
  registry?.documentIds.push(id)
  return id
}

export async function createMeeting(
  request: APIRequestContext,
  token: string,
  input: { companyId: string; title: string; scheduledAt: Date; interactionType?: string; ownerUserId?: string },
  registry?: CleanupRegistry,
): Promise<string> {
  const response = await apiRequest(request, 'POST', INTERACTIONS_PATH, {
    token,
    data: {
      entityId: input.companyId,
      interactionType: input.interactionType ?? 'legal_meeting',
      title: input.title,
      status: 'planned',
      scheduledAt: input.scheduledAt.toISOString(),
      durationMinutes: 60,
      ...(input.ownerUserId ? { ownerUserId: input.ownerUserId } : {}),
    },
  })
  expect(response.status(), 'POST interaction should return 201').toBe(201)
  const id = await readId(response, 'interaction')
  registry?.meetingIds.push(id)
  return id
}

export async function createCase(
  request: APIRequestContext,
  token: string,
  data: Record<string, unknown>,
  registry?: CleanupRegistry,
): Promise<{ id: string; updatedAt: string | null }> {
  const response = await apiRequest(request, 'POST', CASES_PATH, { token, data })
  expect(response.status(), 'POST legal case should return 201').toBe(201)
  const body = await readJsonSafe<{ id?: string; updatedAt?: string | null }>(response)
  expect(typeof body?.id, 'case create response should include id').toBe('string')
  registry?.caseIds.push(body?.id as string)
  return { id: body?.id as string, updatedAt: body?.updatedAt ?? null }
}

export async function listCases(request: APIRequestContext, token: string, query: string): Promise<CaseList> {
  const response = await apiRequest(request, 'GET', `${CASES_PATH}?${query}`, { token })
  expect(response.status(), 'GET legal cases should return 200').toBe(200)
  return (await readJsonSafe<CaseList>(response)) ?? {}
}

export async function attachDocument(
  request: APIRequestContext,
  token: string,
  caseId: string,
  documentId: string,
  registry?: CleanupRegistry,
): Promise<string> {
  const response = await apiRequest(request, 'POST', `${CASES_PATH}/${caseId}/documents`, { token, data: { documentId } })
  expect(response.status(), 'POST case document should return 201').toBe(201)
  const body = await readJsonSafe<{ matterId?: string }>(response)
  expect(typeof body?.matterId, 'attach response should include matterId').toBe('string')
  registry?.matterIds.push(body?.matterId as string)
  return body?.matterId as string
}

async function deleteQuietly(request: APIRequestContext, token: string | null, path: string): Promise<void> {
  if (!token) return
  await apiRequest(request, 'DELETE', path, { token }).catch(() => undefined)
}

export type CleanupRegistry = {
  matterIds: string[]
  caseIds: string[]
  meetingIds: string[]
  documentIds: string[]
  companyIds: string[]
}

export function createCleanupRegistry(): CleanupRegistry {
  return { matterIds: [], caseIds: [], meetingIds: [], documentIds: [], companyIds: [] }
}

/**
 * Deletes everything a spec registered, from `test.afterAll` with a fresh
 * request context: it runs with its own timeout, so records are removed even
 * when the test itself timed out (a `finally` block does not get that chance).
 */
export async function cleanupRegistered(registry: CleanupRegistry): Promise<void> {
  const context = await playwrightRequest.newContext({ baseURL: process.env.BASE_URL?.trim() || undefined })
  try {
    const token = await getAuthToken(context, 'admin')
    await cleanup(context, token, registry)
  } finally {
    await context.dispose()
  }
  registry.matterIds.length = 0
  registry.caseIds.length = 0
  registry.meetingIds.length = 0
  registry.documentIds.length = 0
  registry.companyIds.length = 0
}

export async function cleanup(
  request: APIRequestContext,
  token: string | null,
  ids: { matterIds?: Array<string | null>; caseIds?: Array<string | null>; meetingIds?: Array<string | null>; documentIds?: Array<string | null>; companyIds?: Array<string | null> },
): Promise<void> {
  for (const id of ids.matterIds ?? []) if (id) await deleteQuietly(request, token, `${MATTERS_PATH}?id=${encodeURIComponent(id)}`)
  for (const id of ids.caseIds ?? []) if (id) await deleteQuietly(request, token, `${CASES_PATH}?id=${encodeURIComponent(id)}`)
  for (const id of ids.meetingIds ?? []) if (id) await deleteQuietly(request, token, `${INTERACTIONS_PATH}?id=${encodeURIComponent(id)}`)
  for (const id of ids.documentIds ?? []) if (id) await deleteQuietly(request, token, `/api/documents/${encodeURIComponent(id)}`)
  for (const id of ids.companyIds ?? []) if (id) await deleteQuietly(request, token, `${COMPANIES_PATH}?id=${encodeURIComponent(id)}`)
}
