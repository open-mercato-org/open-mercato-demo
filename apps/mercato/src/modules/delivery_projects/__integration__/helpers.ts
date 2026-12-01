import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { config as loadEnv } from 'dotenv'
import { expect, type APIRequestContext } from '@playwright/test'
import { apiRequest } from '@open-mercato/core/helpers/integration/api'
import {
  createCompanyFixture,
  createDealFixture,
  createPersonFixture,
  deleteEntityIfExists,
} from '@open-mercato/core/helpers/integration/crmFixtures'
import { getTokenScope, readJsonSafe } from '@open-mercato/core/helpers/integration/generalFixtures'
import { drainIntegrationQueue } from '@open-mercato/core/helpers/integration/queue'

const APP_ROOT = process.env.OM_TEST_APP_ROOT?.trim()
  ? path.resolve(process.env.OM_TEST_APP_ROOT as string)
  : path.resolve(process.cwd(), 'apps/mercato')

if (!process.env.OM_TEST_APP_ROOT?.trim()) {
  loadEnv({ path: path.resolve(APP_ROOT, '.env') })
  process.env.QUEUE_BASE_DIR = path.resolve(APP_ROOT, '.mercato/queue')
}

export const PROJECTS_API = '/api/delivery_projects/projects'
export const MEMBERS_API = '/api/delivery_projects/members'
export const MILESTONES_API = '/api/delivery_projects/milestones'
export const LEAD_FROM_CALL_API = '/api/delivery_projects/leads/from-call'
export const ENSURE_PIPELINE_API = '/api/delivery_projects/settings/ensure-pipeline'

export type BizdevPipeline = {
  pipelineId: string
  leadStageId: string
  stages: Array<{ id: string; label: string; order: number }>
}

export type ProjectItem = {
  id: string
  name: string
  dealId: string | null
  customerCompanyId: string | null
  customerPersonId: string | null
  ownerUserId: string | null
  status: string
  startDate: string | null
  updatedAt: string | null
  progress?: { total: number; done: number; skipped: number; open: number; allClosed: boolean }
}

export type MemberItem = { id: string; userId: string; role: string }
export type MilestoneItem = { id: string; title: string; sequence: number; dueDate: string | null; status: string; updatedAt: string | null }

export function uniqueStamp(): string {
  return randomUUID().replaceAll('-', '').slice(0, 10).toUpperCase()
}

export function currentUserId(token: string): string {
  const { userId } = getTokenScope(token)
  expect(userId, 'token carries a user id').toBeTruthy()
  return userId
}

export function addDays(dateOnly: string, days: number): string {
  const [year, month, day] = dateOnly.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day) + days * 86_400_000).toISOString().slice(0, 10)
}

export async function ensureBizdevPipeline(request: APIRequestContext, token: string): Promise<BizdevPipeline> {
  const response = await apiRequest(request, 'POST', ENSURE_PIPELINE_API, { token, data: {} })
  const body = await readJsonSafe<BizdevPipeline>(response)
  expect(response.status(), `ensure pipeline failed: ${JSON.stringify(body)}`).toBe(200)
  return body as BizdevPipeline
}

export async function createCrmFixtures(request: APIRequestContext, token: string, stamp: string) {
  const companyId = await createCompanyFixture(request, token, `QA BizDev Co ${stamp}`)
  const personId = await createPersonFixture(request, token, {
    firstName: 'QA',
    lastName: `Champion ${stamp}`,
    displayName: `QA Champion ${stamp}`,
    companyEntityId: companyId,
  })
  return { companyId, personId }
}

export async function convertCall(
  request: APIRequestContext,
  token: string,
  input: { personId: string; companyId: string; ownerUserId: string; touchId: string; prospectId: string },
) {
  const response = await apiRequest(request, 'POST', LEAD_FROM_CALL_API, { token, data: input })
  const body = await readJsonSafe<{ ok?: boolean; outcome?: string; dealId?: string; leadLinkId?: string }>(response)
  expect([200, 201], `convert call failed: ${JSON.stringify(body)}`).toContain(response.status())
  return { status: response.status(), body: body ?? {} }
}

export async function readDeal(request: APIRequestContext, token: string, dealId: string) {
  const response = await apiRequest(request, 'GET', `/api/customers/deals/${encodeURIComponent(dealId)}`, { token })
  expect(response.ok(), `read deal ${dealId}`).toBeTruthy()
  return (await readJsonSafe<{
    deal?: { id: string; pipelineId: string | null; pipelineStageId: string | null; ownerUserId: string | null; source: string | null; status: string | null; updatedAt?: string | null }
    people?: Array<{ id: string }>
    companies?: Array<{ id: string }>
  }>(response)) ?? {}
}

export async function readCompanyLifecycle(request: APIRequestContext, token: string, companyId: string): Promise<string | null> {
  const response = await apiRequest(request, 'GET', `/api/customers/companies/${encodeURIComponent(companyId)}`, { token })
  expect(response.ok(), `read company ${companyId}`).toBeTruthy()
  const body = await readJsonSafe<{ company?: { lifecycleStage?: string | null } }>(response)
  return body?.company?.lifecycleStage ?? null
}

export async function setDealStatus(request: APIRequestContext, token: string, dealId: string, status: 'win' | 'open') {
  const data = status === 'win' ? { id: dealId, status: 'win', closureOutcome: 'won' } : { id: dealId, status: 'open' }
  const response = await apiRequest(request, 'PUT', '/api/customers/deals', { token, data })
  expect(response.ok(), `set deal ${dealId} ${status}: ${response.status()}`).toBeTruthy()
}

export async function createDealInPipeline(
  request: APIRequestContext,
  token: string,
  input: { title: string; pipelineId: string; pipelineStageId: string; ownerUserId: string; companyId: string; personId: string },
): Promise<string> {
  return createDealFixture(request, token, {
    title: input.title,
    pipelineId: input.pipelineId,
    pipelineStageId: input.pipelineStageId,
    ownerUserId: input.ownerUserId,
    companyIds: [input.companyId],
    personIds: [input.personId],
  })
}

export async function listProjectsForDeal(request: APIRequestContext, token: string, dealId: string): Promise<ProjectItem[]> {
  const response = await apiRequest(request, 'GET', `${PROJECTS_API}?dealId=${encodeURIComponent(dealId)}&pageSize=10`, { token })
  expect(response.ok()).toBeTruthy()
  const body = await readJsonSafe<{ items?: ProjectItem[] }>(response)
  return body?.items ?? []
}

export async function drainEvents(): Promise<void> {
  try {
    await drainIntegrationQueue('events', { appRoot: APP_ROOT })
  } catch {
    return
  }
}

export async function waitForProject(request: APIRequestContext, token: string, dealId: string, timeoutMs = 30_000): Promise<ProjectItem> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const items = await listProjectsForDeal(request, token, dealId)
    if (items[0]) return items[0]
    await drainEvents()
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw new Error(`[internal] no delivery project was created for deal ${dealId}`)
}

export async function listMembers(request: APIRequestContext, token: string, projectId: string): Promise<MemberItem[]> {
  const response = await apiRequest(request, 'GET', `${MEMBERS_API}?projectId=${encodeURIComponent(projectId)}&pageSize=100`, { token })
  expect(response.ok()).toBeTruthy()
  return (await readJsonSafe<{ items?: MemberItem[] }>(response))?.items ?? []
}

export async function listMilestones(request: APIRequestContext, token: string, projectId: string): Promise<MilestoneItem[]> {
  const response = await apiRequest(
    request,
    'GET',
    `${MILESTONES_API}?projectId=${encodeURIComponent(projectId)}&pageSize=100&sortField=sequence&sortDir=asc`,
    { token },
  )
  expect(response.ok()).toBeTruthy()
  return (await readJsonSafe<{ items?: MilestoneItem[] }>(response))?.items ?? []
}

export async function cleanupProjectGraph(request: APIRequestContext, token: string | null, projectId: string | null): Promise<void> {
  if (!token || !projectId) return
  try {
    const [members, milestones] = await Promise.all([listMembers(request, token, projectId), listMilestones(request, token, projectId)])
    for (const member of members) await deleteEntityIfExists(request, token, MEMBERS_API, member.id)
    for (const milestone of milestones) await deleteEntityIfExists(request, token, MILESTONES_API, milestone.id)
  } catch {
    return
  } finally {
    await deleteEntityIfExists(request, token, PROJECTS_API, projectId)
  }
}

export async function cleanupCrm(
  request: APIRequestContext,
  token: string | null,
  ids: { dealIds?: Array<string | null>; personId?: string | null; companyId?: string | null },
): Promise<void> {
  for (const dealId of ids.dealIds ?? []) await deleteEntityIfExists(request, token, '/api/customers/deals', dealId ?? null)
  await deleteEntityIfExists(request, token, '/api/customers/people', ids.personId ?? null)
  await deleteEntityIfExists(request, token, '/api/customers/companies', ids.companyId ?? null)
}
