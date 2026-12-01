import { randomUUID } from 'node:crypto'
import { expect, type APIRequestContext } from '@playwright/test'
import { apiRequest } from '@open-mercato/core/helpers/integration/api'
import { deleteEntityIfExists } from '@open-mercato/core/helpers/integration/crmFixtures'

export const STRATEGIES_API = '/api/bizdev_playbooks/strategies'
export const VERSIONS_API = '/api/bizdev_playbooks/strategy-versions'
export const HOOKS_API = '/api/bizdev_playbooks/hooks'
export const MATCH_API = '/api/bizdev_playbooks/hooks/match'

export type PlaybookFixture = {
  suffix: string
  strategyIds: string[]
  hookIds: string[]
}

export type VersionRecord = {
  id: string
  strategyId: string
  versionNumber: number
  status: string
  weights: { fit: number; warmth: number; timing: number } | null
  updatedAt: string
}

export type HookRecord = {
  id: string
  title: string
  status: string
  updatedAt: string
}

export function uniqueSuffix(): string {
  return randomUUID().replaceAll('-', '').slice(0, 10)
}

export function createFixture(): PlaybookFixture {
  return { suffix: uniqueSuffix(), strategyIds: [], hookIds: [] }
}

export const BASE_CONTEXT = {
  company: { industry: 'freight forwarding', headcount: 640, country: 'DE', isCustomer: false },
  facts: {
    'trigger:new_coo': { value: 'New COO appointed', observedAt: '2026-10-01', ageDays: 60 },
  },
  triggers: [{ key: 'trigger:new_coo', ageDays: 60 }],
  person: { seat: 'COO', seniority: 'c_level', warmthLevel: 'acquaintance' },
}

export function strategyPayload(fixture: PlaybookFixture, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: `TC BizDev strategy ${fixture.suffix}`,
    description: 'Integration test strategy',
    segment: 'Mid-market logistics companies (integration test)',
    industries: ['logistics', 'freight forwarding'],
    sizeMin: 200,
    sizeMax: 2000,
    geographies: ['DE', 'PL'],
    targetSeats: [{ title: 'COO', priority: 1 }],
    triggers: [{ key: 'trigger:new_coo', label: 'New COO hired', maxAgeDays: 120 }],
    weights: { fit: 40, warmth: 30, timing: 30 },
    bandThresholds: { hot: 70, warm: 45 },
    confidenceThreshold: 0.7,
    ...overrides,
  }
}

export async function createStrategy(
  request: APIRequestContext,
  token: string,
  fixture: PlaybookFixture,
  overrides: Record<string, unknown> = {},
): Promise<{ id: string; draftVersionId: string }> {
  const response = await apiRequest(request, 'POST', STRATEGIES_API, { token, data: strategyPayload(fixture, overrides) })
  expect(response.status(), `create strategy failed: ${await response.text()}`).toBe(201)
  const body = (await response.json()) as { id: string; draftVersionId: string }
  fixture.strategyIds.push(body.id)
  return body
}

export async function readVersions(request: APIRequestContext, token: string, strategyId: string): Promise<VersionRecord[]> {
  const response = await apiRequest(request, 'GET', `${VERSIONS_API}?strategyId=${strategyId}&pageSize=50`, { token })
  expect(response.ok(), `read versions failed: ${response.status()}`).toBeTruthy()
  const body = (await response.json()) as { items?: VersionRecord[] }
  return body.items ?? []
}

export async function readVersion(request: APIRequestContext, token: string, id: string): Promise<VersionRecord> {
  const response = await apiRequest(request, 'GET', `${VERSIONS_API}?ids=${id}&pageSize=1`, { token })
  expect(response.ok(), `read version failed: ${response.status()}`).toBeTruthy()
  const body = (await response.json()) as { items?: VersionRecord[] }
  expect(body.items?.length).toBe(1)
  return body.items![0]
}

export async function publishVersion(
  request: APIRequestContext,
  token: string,
  versionId: string,
  changelog = 'Integration test publish',
) {
  return apiRequest(request, 'POST', `${VERSIONS_API}/${versionId}/publish`, { token, data: { changelog } })
}

export function liveReadyHookPayload(fixture: PlaybookFixture, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    title: `TC hook ${fixture.suffix}`,
    caseSummary: 'Fictional integration-test case.',
    publishedCaseUrl: `https://example.com/cases/tc-${fixture.suffix}`,
    publishedFigures: [{ key: 'dispatch_time', label: 'Dispatch planning time', value: '-32', unit: '%' }],
    messageTemplate: 'Hi {{person.firstName}}, {{company.name}} could cut planning time by {{figure.dispatch_time}}.',
    channels: ['linkedin_dm', 'email'],
    useWhen: {
      operator: 'AND',
      rules: [
        { field: 'company.headcount', operator: '>=', value: 200 },
        { field: 'company.country', operator: '=', value: 'DE' },
      ],
    },
    dontUseWhen: { operator: 'OR', rules: [{ field: 'company.isCustomer', operator: '=', value: true }] },
    priority: 10,
    ...overrides,
  }
}

export async function createHook(
  request: APIRequestContext,
  token: string,
  fixture: PlaybookFixture,
  data: Record<string, unknown>,
): Promise<string> {
  const response = await apiRequest(request, 'POST', HOOKS_API, { token, data })
  expect(response.status(), `create hook failed: ${await response.text()}`).toBe(201)
  const id = ((await response.json()) as { id: string }).id
  fixture.hookIds.push(id)
  return id
}

export async function readHook(request: APIRequestContext, token: string, id: string): Promise<HookRecord> {
  const response = await apiRequest(request, 'GET', `${HOOKS_API}?ids=${id}&pageSize=1`, { token })
  expect(response.ok(), `read hook failed: ${response.status()}`).toBeTruthy()
  const body = (await response.json()) as { items?: HookRecord[] }
  expect(body.items?.length).toBe(1)
  return body.items![0]
}

export async function setHookStatus(request: APIRequestContext, token: string, id: string, status: string) {
  return apiRequest(request, 'POST', `${HOOKS_API}/${id}/status`, { token, data: { status } })
}

export async function cleanupFixture(
  request: APIRequestContext,
  token: string | null,
  fixture: PlaybookFixture | null,
): Promise<void> {
  if (!fixture || !token) return
  for (const id of fixture.hookIds) {
    try {
      await setHookStatus(request, token, id, 'retired')
    } catch {
      continue
    }
  }
  for (const id of fixture.hookIds) await deleteEntityIfExists(request, token, HOOKS_API, id)
  for (const id of fixture.strategyIds) await deleteEntityIfExists(request, token, STRATEGIES_API, id)
}
