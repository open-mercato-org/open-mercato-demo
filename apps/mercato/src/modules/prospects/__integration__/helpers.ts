import { randomUUID } from 'node:crypto'
import { expect, type APIRequestContext } from '@playwright/test'
import { apiRequest } from '@open-mercato/core/helpers/integration/api'
import { deleteEntityIfExists } from '@open-mercato/core/helpers/integration/crmFixtures'
import {
  createRoleFixture,
  createUserFixture,
  deleteRoleIfExists,
  deleteUserIfExists,
  getAuthToken,
  setUserAclVisibility,
} from '@open-mercato/core/helpers/integration/authFixtures'
import { getTokenContext, readJsonSafe } from '@open-mercato/core/helpers/integration/generalFixtures'

export const STRATEGIES_API = '/api/bizdev_playbooks/strategies'
export const VERSIONS_API = '/api/bizdev_playbooks/strategy-versions'
export const COMPANIES_API = '/api/prospects/companies'
export const FACTS_API = '/api/prospects/facts'
export const SEATS_API = '/api/prospects/seats'
export const PROSPECTS_API = '/api/prospects/prospects'
export const CONNECTIONS_API = '/api/prospects/connections'
export const WORK_LIST_API = '/api/prospects/work-list'
export const CRM_COMPANIES_API = '/api/customers/companies'
export const CRM_PEOPLE_API = '/api/customers/people'
export const TEST_PASSWORD = 'Secret123!'

export type ProspectRecord = {
  id: string
  customerPersonId: string
  customerCompanyId: string
  strategyId: string
  strategyVersionId: string | null
  ownerUserId: string | null
  operatorUserId: string | null
  warmthLevel: string | null
  fitScore: number | null
  warmthScore: number | null
  timingScore: number | null
  weightedScore: number | null
  band: string | null
  nextAction: string | null
  introUserId: string | null
  breakdown: { warmthLevel?: string; warmthDerived?: boolean } | null
  outreachState: string
  scoredAt: string | null
  updatedAt: string | null
}

export type SeatRecord = {
  id: string
  rank: number
  role: string
  customerPersonId: string
  updatedAt: string | null
}

export type Fixture = {
  stamp: string
  strategyIds: string[]
  profileIds: string[]
  companyIds: string[]
  personIds: string[]
  connectionIds: Array<{ id: string; token: string }>
  userIds: string[]
  roleIds: string[]
}

export function createFixture(): Fixture {
  return {
    stamp: randomUUID().replaceAll('-', '').slice(0, 10),
    strategyIds: [],
    profileIds: [],
    companyIds: [],
    personIds: [],
    connectionIds: [],
    userIds: [],
    roleIds: [],
  }
}

export function daysAgo(days: number): string {
  const date = new Date()
  date.setUTCDate(date.getUTCDate() - days)
  return date.toISOString().slice(0, 10)
}

export async function createPublishedStrategy(
  request: APIRequestContext,
  token: string,
  fixture: Fixture,
  overrides: Record<string, unknown> = {},
): Promise<{ strategyId: string; versionId: string }> {
  const response = await apiRequest(request, 'POST', STRATEGIES_API, {
    token,
    data: {
      name: `TC prospects strategy ${fixture.stamp}`,
      description: 'Prospects integration test strategy',
      segment: 'Mid-market logistics (integration test)',
      industries: ['logistics', 'freight forwarding'],
      sizeMin: 200,
      sizeMax: 2000,
      geographies: ['DE', 'PL'],
      targetSeats: [
        { title: 'COO', priority: 1 },
        { title: 'Head of Operations', priority: 2 },
      ],
      triggers: [{ key: 'trigger:new_coo', label: 'New COO hired', maxAgeDays: 120 }],
      weights: { fit: 40, warmth: 30, timing: 30 },
      bandThresholds: { hot: 70, warm: 45 },
      confidenceThreshold: 0.7,
      ...overrides,
    },
  })
  const body = await readJsonSafe<{ id?: string; draftVersionId?: string }>(response)
  expect(response.status(), `create strategy failed: ${JSON.stringify(body)}`).toBe(201)
  const strategyId = body?.id as string
  fixture.strategyIds.push(strategyId)
  const versionId = body?.draftVersionId as string
  const publish = await apiRequest(request, 'POST', `${VERSIONS_API}/${versionId}/publish`, {
    token,
    data: { changelog: 'Integration test v1' },
  })
  expect(publish.status(), `publish failed: ${await publish.text()}`).toBe(200)
  return { strategyId, versionId }
}

export async function addCompany(
  request: APIRequestContext,
  token: string,
  fixture: Fixture,
  input: { strategyId: string; name: string; domain?: string; industry?: string; country?: string; headcount?: number },
): Promise<{ profileId: string; customerCompanyId: string; created: boolean; companyCreated: boolean; matchedBy: string | null }> {
  const response = await apiRequest(request, 'POST', COMPANIES_API, {
    token,
    data: {
      strategyId: input.strategyId,
      company: {
        name: input.name,
        domain: input.domain ?? null,
        industry: input.industry ?? null,
        country: input.country ?? null,
        headcount: input.headcount ?? null,
      },
    },
  })
  const body = await readJsonSafe<{ id: string; customerCompanyId: string; created: boolean; companyCreated: boolean; matchedBy: string | null }>(response)
  expect(response.status(), `add company failed: ${JSON.stringify(body)}`).toBe(201)
  if (!fixture.profileIds.includes(body!.id)) fixture.profileIds.push(body!.id)
  if (body!.companyCreated) fixture.companyIds.push(body!.customerCompanyId)
  return { profileId: body!.id, ...body! }
}

export type SeatInput = {
  customerCompanyId: string
  strategyId: string
  rank: number
  seatTitle: string
  firstName: string
  lastName: string
  profileUrl?: string | null
}

export async function setSeat(request: APIRequestContext, token: string, input: SeatInput) {
  return apiRequest(request, 'POST', SEATS_API, {
    token,
    data: {
      customerCompanyId: input.customerCompanyId,
      strategyId: input.strategyId,
      rank: input.rank,
      seatTitle: input.seatTitle,
      rationale: 'Integration test seat',
      person: {
        firstName: input.firstName,
        lastName: input.lastName,
        jobTitle: input.seatTitle,
        profileUrl: input.profileUrl ?? null,
      },
    },
  })
}

export async function setSeatOk(
  request: APIRequestContext,
  token: string,
  fixture: Fixture,
  input: SeatInput,
): Promise<{ id: string; customerPersonId: string; prospectId: string }> {
  const response = await setSeat(request, token, input)
  const body = await readJsonSafe<{ id: string; customerPersonId: string; prospectId: string; personCreated: boolean }>(response)
  expect(response.status(), `set seat failed: ${JSON.stringify(body)}`).toBe(201)
  if (body!.personCreated && !fixture.personIds.includes(body!.customerPersonId)) fixture.personIds.push(body!.customerPersonId)
  return body!
}

export async function readProspect(request: APIRequestContext, token: string, id: string): Promise<ProspectRecord> {
  const response = await apiRequest(request, 'GET', `${PROSPECTS_API}?ids=${id}&pageSize=1`, { token })
  expect(response.ok(), `read prospect failed: ${response.status()}`).toBeTruthy()
  const body = await readJsonSafe<{ items?: ProspectRecord[] }>(response)
  expect(body?.items?.length, 'prospect should be visible').toBe(1)
  return body!.items![0]
}

export async function readSeats(request: APIRequestContext, token: string, companyId: string, strategyId: string): Promise<SeatRecord[]> {
  const response = await apiRequest(request, 'GET', `${SEATS_API}?customerCompanyId=${companyId}&strategyId=${strategyId}&pageSize=10`, { token })
  expect(response.ok()).toBeTruthy()
  const body = await readJsonSafe<{ items?: SeatRecord[] }>(response)
  return [...(body?.items ?? [])].sort((left, right) => left.rank - right.rank)
}

export function connectionsCsv(rows: Array<{ firstName: string; lastName: string; url?: string; company: string; position: string }>): string {
  const header = 'First Name,Last Name,URL,Email Address,Company,Position,Connected On'
  const lines = rows.map((row) => [row.firstName, row.lastName, row.url ?? '', 'someone@example.com', row.company, row.position, '05 Nov 2024'].join(','))
  return ['Notes:', '"Integration test export"', '', header, ...lines].join('\n')
}

export async function importConnections(
  request: APIRequestContext,
  token: string,
  fixture: Fixture,
  content: string,
): Promise<{ imported: number; matched: number }> {
  const response = await apiRequest(request, 'POST', `${CONNECTIONS_API}/import`, { token, data: { content } })
  const body = await readJsonSafe<{ imported: number; matched: number }>(response)
  expect(response.status(), `connections import failed: ${JSON.stringify(body)}`).toBe(200)
  const list = await apiRequest(request, 'GET', `${CONNECTIONS_API}?scope=mine&pageSize=100`, { token })
  const listBody = await readJsonSafe<{ items?: Array<{ id: string }> }>(list)
  for (const item of listBody?.items ?? []) {
    if (!fixture.connectionIds.some((entry) => entry.id === item.id)) fixture.connectionIds.push({ id: item.id, token })
  }
  return body!
}

export async function createScopedUser(
  request: APIRequestContext,
  adminToken: string,
  fixture: Fixture,
  label: string,
  features: string[],
): Promise<{ userId: string; email: string; token: string }> {
  const { organizationId, tenantId } = getTokenContext(adminToken)
  const roleId = await createRoleFixture(request, adminToken, { name: `TC prospects ${label} ${fixture.stamp}`, tenantId })
  fixture.roleIds.push(roleId)
  const email = `tc.prospects.${label}.${fixture.stamp}@example.com`
  const userId = await createUserFixture(request, adminToken, {
    email,
    password: TEST_PASSWORD,
    organizationId,
    roles: [roleId],
    name: `TC ${label} ${fixture.stamp}`,
  })
  fixture.userIds.push(userId)
  await setUserAclVisibility(request, adminToken, { userId, organizations: [organizationId], features })
  const token = await getAuthToken(request, email, TEST_PASSWORD)
  return { userId, email, token }
}

export async function cleanupFixture(request: APIRequestContext, adminToken: string | null, fixture: Fixture): Promise<void> {
  if (!adminToken) return
  for (const connection of fixture.connectionIds) {
    await deleteEntityIfExists(request, connection.token, CONNECTIONS_API, connection.id)
  }
  for (const profileId of fixture.profileIds) await deleteEntityIfExists(request, adminToken, COMPANIES_API, profileId)
  for (const personId of fixture.personIds) await deleteEntityIfExists(request, adminToken, CRM_PEOPLE_API, personId)
  for (const companyId of fixture.companyIds) await deleteEntityIfExists(request, adminToken, CRM_COMPANIES_API, companyId)
  for (const strategyId of fixture.strategyIds) await deleteEntityIfExists(request, adminToken, STRATEGIES_API, strategyId)
  for (const userId of fixture.userIds) await deleteUserIfExists(request, adminToken, userId)
  for (const roleId of fixture.roleIds) await deleteRoleIfExists(request, adminToken, roleId)
}
