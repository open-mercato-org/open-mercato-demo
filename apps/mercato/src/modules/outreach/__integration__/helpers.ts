import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { expect, type APIRequestContext, type APIResponse } from '@playwright/test'
import { apiRequest, getAuthToken } from '@open-mercato/core/helpers/integration/api'
import { createUserFixture, deleteUserIfExists, createRoleFixture, deleteRoleIfExists, setRoleAclFeatures } from '@open-mercato/core/helpers/integration/authFixtures'
import { deleteEntityIfExists } from '@open-mercato/core/helpers/integration/crmFixtures'
import { getTokenScope, readJsonSafe } from '@open-mercato/core/helpers/integration/generalFixtures'

const APP_ROOT = process.env.OM_TEST_APP_ROOT?.trim()
  ? path.resolve(process.env.OM_TEST_APP_ROOT as string)
  : path.resolve(process.cwd(), 'apps/mercato')
const CLI_BIN = path.resolve(APP_ROOT, '..', '..', 'packages', 'cli', 'dist', 'bin.js')

export const DRAFTS_API = '/api/outreach/drafts'
export const TOUCHES_API = '/api/outreach/touches'
const STRATEGIES_API = '/api/bizdev_playbooks/strategies'
const VERSIONS_API = '/api/bizdev_playbooks/strategy-versions'
const HOOKS_API = '/api/bizdev_playbooks/hooks'

export const TEST_PASSWORD = 'Outreach-Test-1!'

export type OutreachFixture = {
  stamp: string
  strategyId: string | null
  hookIds: string[]
  companyId: string | null
  personIds: string[]
  userIds: string[]
  roleIds: string[]
}

export type ProspectSetup = {
  prospectId: string
  personId: string
  companyId: string
  confirmedFactId: string
  likelyFactId: string
  hookId: string
  draftHookId: string
}

export function newFixture(): OutreachFixture {
  return {
    stamp: randomUUID().replaceAll('-', '').slice(0, 10),
    strategyId: null,
    hookIds: [],
    companyId: null,
    personIds: [],
    userIds: [],
    roleIds: [],
  }
}

export function scopeOf(token: string) {
  return getTokenScope(token)
}

async function expectStatus(response: APIResponse, statuses: number[], label: string): Promise<Record<string, unknown>> {
  const body = (await readJsonSafe<Record<string, unknown>>(response)) ?? {}
  expect(statuses, `${label}: ${response.status()} ${JSON.stringify(body)}`).toContain(response.status())
  return body
}

export async function createStrategyWithHooks(request: APIRequestContext, token: string, fixture: OutreachFixture) {
  const strategy = await expectStatus(
    await apiRequest(request, 'POST', STRATEGIES_API, {
      token,
      data: {
        name: `TC Outreach strategy ${fixture.stamp}`,
        segment: 'Mid-market logistics (outreach integration test)',
        industries: ['logistics'],
        sizeMin: 200,
        sizeMax: 2000,
        geographies: ['DE'],
        targetSeats: [{ title: 'COO', priority: 1 }],
        triggers: [{ key: 'trigger:new_coo', label: 'New COO hired', maxAgeDays: 120 }],
        weights: { fit: 40, warmth: 30, timing: 30 },
        bandThresholds: { hot: 70, warm: 45 },
        confidenceThreshold: 0.7,
      },
    }),
    [201],
    'create strategy',
  )
  fixture.strategyId = String(strategy.id)
  await expectStatus(
    await apiRequest(request, 'POST', `${VERSIONS_API}/${String(strategy.draftVersionId)}/publish`, { token, data: { changelog: 'Outreach test' } }),
    [200],
    'publish strategy version',
  )
  const hookPayload = {
    strategyId: fixture.strategyId,
    caseSummary: 'Fictional outreach integration-test case.',
    publishedCaseUrl: `https://example.com/cases/outreach-${fixture.stamp}`,
    publishedFigures: [
      { key: 'dispatch_time', label: 'Dispatch planning time', value: '-32', unit: '%' },
      { key: 'onboarding_days', label: 'Onboarding days', value: '9', unit: 'days' },
      { key: 'documents', label: 'Documents per month', value: '14,000', unit: 'documents' },
    ],
    messageTemplate: 'Hi {{person.firstName}}, a carrier cut planning time by {{figure.dispatch_time}}.',
    channels: ['linkedin_connection_note', 'linkedin_dm', 'email'],
    useWhen: { operator: 'AND', rules: [{ field: 'company.country', operator: '=', value: 'DE' }] },
    dontUseWhen: { operator: 'OR', rules: [{ field: 'company.isCustomer', operator: '=', value: true }] },
    priority: 1000,
  }
  const live = await expectStatus(
    await apiRequest(request, 'POST', HOOKS_API, { token, data: { ...hookPayload, title: `TC live hook ${fixture.stamp}` } }),
    [201],
    'create live hook',
  )
  const liveId = String(live.id)
  fixture.hookIds.push(liveId)
  await expectStatus(await apiRequest(request, 'POST', `${HOOKS_API}/${liveId}/status`, { token, data: { status: 'live' } }), [200], 'publish hook')
  const draft = await expectStatus(
    await apiRequest(request, 'POST', HOOKS_API, { token, data: { ...hookPayload, title: `TC draft hook ${fixture.stamp}`, priority: 999 } }),
    [201],
    'create draft hook',
  )
  fixture.hookIds.push(String(draft.id))
  return { hookId: liveId, draftHookId: String(draft.id) }
}

export async function createProspect(
  request: APIRequestContext,
  token: string,
  fixture: OutreachFixture,
  hooks: { hookId: string; draftHookId: string },
): Promise<ProspectSetup> {
  if (!fixture.strategyId) throw new Error('[internal] strategy fixture missing')
  const company = await expectStatus(
    await apiRequest(request, 'POST', '/api/prospects/companies', {
      token,
      data: {
        strategyId: fixture.strategyId,
        company: {
          name: `TC Outreach Logistics ${fixture.stamp}`,
          domain: `tc-outreach-${fixture.stamp}.example.com`,
          industry: 'logistics',
          country: 'DE',
          headcount: 640,
        },
      },
    }),
    [201],
    'add prospect company',
  )
  const companyId = String(company.customerCompanyId)
  fixture.companyId = companyId
  const confirmed = await expectStatus(
    await apiRequest(request, 'POST', '/api/prospects/facts', {
      token,
      data: {
        customerCompanyId: companyId,
        strategyId: fixture.strategyId,
        key: 'fleet_size',
        value: '120 trucks',
        sourceUrl: 'https://example.com/fleet',
        observedAt: new Date().toISOString().slice(0, 10),
        origin: 'human',
      },
    }),
    [201],
    'record confirmed fact',
  )
  const likely = await expectStatus(
    await apiRequest(request, 'POST', '/api/prospects/facts', {
      token,
      data: {
        customerCompanyId: companyId,
        strategyId: fixture.strategyId,
        key: 'new_warehouse',
        value: 'Opening a warehouse in Poznań',
        sourceUrl: 'https://example.com/warehouse',
        observedAt: new Date().toISOString().slice(0, 10),
        confidence: 0.2,
        origin: 'agent',
      },
    }),
    [201],
    'record likely fact',
  )
  expect(likely.status).toBe('likely')
  const seat = await expectStatus(
    await apiRequest(request, 'POST', '/api/prospects/seats', {
      token,
      data: {
        customerCompanyId: companyId,
        strategyId: fixture.strategyId,
        rank: 1,
        seatTitle: 'COO',
        person: { firstName: 'Anna', lastName: `Outreach ${fixture.stamp}` },
      },
    }),
    [201],
    'set seat',
  )
  const prospectId = String(seat.prospectId)
  const personId = String(seat.customerPersonId)
  fixture.personIds.push(personId)
  const takeOver = await apiRequest(request, 'POST', `/api/prospects/prospects/${prospectId}/take-over`, {
    token,
    data: { reason: 'Outreach integration test owner' },
  })
  expect([200, 422], `take over: ${takeOver.status()}`).toContain(takeOver.status())
  return {
    prospectId,
    personId,
    companyId,
    confirmedFactId: String(confirmed.id),
    likelyFactId: String(likely.id),
    hookId: hooks.hookId,
    draftHookId: hooks.draftHookId,
  }
}

export async function createDraft(request: APIRequestContext, token: string, data: Record<string, unknown>) {
  const response = await apiRequest(request, 'POST', DRAFTS_API, { token, data })
  const body = (await readJsonSafe<Record<string, unknown>>(response)) ?? {}
  return { status: response.status(), body }
}

export async function readDraft(request: APIRequestContext, token: string, id: string): Promise<Record<string, unknown>> {
  const response = await apiRequest(request, 'GET', `${DRAFTS_API}?ids=${id}&pageSize=1`, { token })
  expect(response.ok(), `read draft ${id}`).toBeTruthy()
  const body = await readJsonSafe<{ items?: Array<Record<string, unknown>> }>(response)
  expect(body?.items?.length).toBe(1)
  return body!.items![0]
}

export async function postAction(request: APIRequestContext, token: string, url: string, data: Record<string, unknown> = {}) {
  const response = await apiRequest(request, 'POST', url, { token, data })
  return { status: response.status(), body: (await readJsonSafe<Record<string, unknown>>(response)) ?? {} }
}

export async function logTouch(request: APIRequestContext, token: string, data: Record<string, unknown>) {
  return postAction(request, token, TOUCHES_API, data)
}

export async function readProspectState(request: APIRequestContext, token: string, prospectId: string): Promise<string | null> {
  const response = await apiRequest(request, 'GET', `/api/outreach/prospects/${prospectId}/overview`, { token })
  expect(response.ok(), `overview ${prospectId}`).toBeTruthy()
  const body = await readJsonSafe<{ prospect?: { outreachState?: string } }>(response)
  return body?.prospect?.outreachState ?? null
}

export async function createUserWithFeatures(
  request: APIRequestContext,
  adminToken: string,
  fixture: OutreachFixture,
  label: string,
  features: string[],
): Promise<{ userId: string; email: string }> {
  const { tenantId, organizationId } = getTokenScope(adminToken)
  const superadminToken = await getAuthToken(request, 'superadmin')
  const roleName = `tc_outreach_${label}_${fixture.stamp}`
  const roleId = await createRoleFixture(request, superadminToken, { name: roleName, tenantId })
  fixture.roleIds.push(roleId)
  await setRoleAclFeatures(request, superadminToken, { roleId, features })
  const email = `tc-outreach-${label}-${fixture.stamp}@example.com`
  const userId = await createUserFixture(request, superadminToken, {
    email,
    password: TEST_PASSWORD,
    organizationId,
    roles: [roleId],
    name: `TC ${label} ${fixture.stamp}`,
  })
  fixture.userIds.push(userId)
  return { userId, email }
}

export function runOutreachSweep(tenantId: string, organizationId: string, prospectId: string, now: Date): string {
  return execFileSync(
    process.execPath,
    [CLI_BIN, 'outreach', 'sweep', '--tenant', tenantId, '--org', organizationId, '--prospect', prospectId, '--now', now.toISOString()],
    { cwd: APP_ROOT, encoding: 'utf8', env: { ...process.env, FORCE_COLOR: '0', NODE_NO_WARNINGS: '1' } },
  )
}

export function plainNote(length: number): string {
  return 'a'.repeat(length)
}

export async function discardActiveDrafts(request: APIRequestContext, token: string, prospectId: string): Promise<void> {
  const response = await apiRequest(request, 'GET', `${DRAFTS_API}?prospectId=${prospectId}&status=pending_approval,approved&pageSize=50`, { token })
  const body = await readJsonSafe<{ items?: Array<{ id: string }> }>(response)
  for (const item of body?.items ?? []) {
    await apiRequest(request, 'POST', `${DRAFTS_API}/${item.id}/discard`, { token, data: {} }).catch(() => undefined)
  }
}

export async function cleanupFixture(request: APIRequestContext, token: string | null, fixture: OutreachFixture | null, prospectIds: string[] = []) {
  if (!token || !fixture) return
  for (const prospectId of prospectIds) await discardActiveDrafts(request, token, prospectId).catch(() => undefined)
  for (const hookId of fixture.hookIds) {
    await apiRequest(request, 'POST', `${HOOKS_API}/${hookId}/status`, { token, data: { status: 'retired' } }).catch(() => undefined)
    await deleteEntityIfExists(request, token, HOOKS_API, hookId)
  }
  for (const personId of fixture.personIds) await deleteEntityIfExists(request, token, '/api/customers/people', personId)
  await deleteEntityIfExists(request, token, '/api/customers/companies', fixture.companyId)
  await deleteEntityIfExists(request, token, STRATEGIES_API, fixture.strategyId)
  if (fixture.userIds.length === 0 && fixture.roleIds.length === 0) return
  const superadminToken = await getAuthToken(request, 'superadmin').catch(() => token)
  for (const userId of fixture.userIds) await deleteUserIfExists(request, superadminToken, userId)
  for (const roleId of fixture.roleIds) await deleteRoleIfExists(request, superadminToken, roleId)
}
