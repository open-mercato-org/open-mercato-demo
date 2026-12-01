import { expect, type APIRequestContext } from '@playwright/test'
import { apiRequest } from '@open-mercato/core/helpers/integration/api'
import { deleteEntityIfExists } from '@open-mercato/core/helpers/integration/crmFixtures'
import { readJsonSafe } from '@open-mercato/core/helpers/integration/generalFixtures'
import { drainIntegrationQueue } from '@open-mercato/core/helpers/integration/queue'
import type { OutreachFixture } from '../../outreach/__integration__/helpers'

export const BIZDEV_AGENTS_API = '/api/bizdev_agents'
const PROCESS_TIMEOUT_MS = 240_000
export const AGENT_TEST_TIMEOUT_MS = 8 * 60_000
const PIPELINE_QUEUES = ['events'] as const

export async function drainPipelineQueues(): Promise<void> {
  for (const queue of PIPELINE_QUEUES) {
    try {
      await drainIntegrationQueue(queue)
    } catch {
      continue
    }
  }
}

export type PipelineRun = {
  subjectKind: string
  subjectId: string
  lastProcess: string
  lastStep: string
  status: string
  errorMessage: string | null
  matchReason: { summary: string; hookId: string | null } | null
  details: Record<string, unknown> | null
}

export type HistoryRow = {
  commandId: string
  actorKind: 'agent' | 'person' | 'system'
  agentId: string | null
  actorUserId: string | null
  onBehalfOfUserId: string | null
  resourceKind: string | null
}

async function json<T>(response: Awaited<ReturnType<typeof apiRequest>>, label: string, statuses: number[] = [200]): Promise<T> {
  const body = await readJsonSafe<T>(response)
  expect(statuses, `${label}: ${response.status()} ${JSON.stringify(body)}`).toContain(response.status())
  return body as T
}

export async function startProcess(request: APIRequestContext, token: string, path: string, data: Record<string, unknown> = {}) {
  return json<{ executionId: string }>(await apiRequest(request, 'POST', `${BIZDEV_AGENTS_API}${path}`, { token, data }), `start ${path}`, [202])
}

export async function readRuns(request: APIRequestContext, token: string, query: Record<string, string>): Promise<PipelineRun[]> {
  const params = new URLSearchParams(query)
  const body = await json<{ items?: PipelineRun[] }>(await apiRequest(request, 'GET', `${BIZDEV_AGENTS_API}/pipeline-runs?${params.toString()}`, { token }), 'pipeline runs')
  return body.items ?? []
}

export async function waitForRun(
  request: APIRequestContext,
  token: string,
  query: Record<string, string>,
  subject: { kind: string; id: string },
  terminal: string[] = ['done', 'failed', 'no_hook', 'draft_failed', 'skipped'],
): Promise<PipelineRun> {
  let found: PipelineRun | null = null
  await expect
    .poll(
      async () => {
        const runs = await readRuns(request, token, query)
        found = runs.find((run) => run.subjectKind === subject.kind && run.subjectId === subject.id) ?? null
        return found && terminal.includes(found.status) ? found.status : null
      },
      { timeout: PROCESS_TIMEOUT_MS, intervals: [1000, 2000, 3000] },
    )
    .not.toBeNull()
  return found as unknown as PipelineRun
}

export async function readHistory(request: APIRequestContext, token: string, query: Record<string, string>): Promise<HistoryRow[]> {
  const params = new URLSearchParams(query)
  const body = await json<{ items?: HistoryRow[] }>(await apiRequest(request, 'GET', `${BIZDEV_AGENTS_API}/pipeline-history?${params.toString()}`, { token }), 'pipeline history')
  return body.items ?? []
}

export async function listItems<T>(request: APIRequestContext, token: string, path: string): Promise<T[]> {
  const body = await json<{ items?: T[] }>(await apiRequest(request, 'GET', path, { token }), `list ${path}`)
  return body.items ?? []
}

export async function addCompany(
  request: APIRequestContext,
  token: string,
  fixture: OutreachFixture,
  company: Record<string, unknown>,
): Promise<string> {
  const body = await json<{ customerCompanyId: string }>(
    await apiRequest(request, 'POST', '/api/prospects/companies', { token, data: { strategyId: fixture.strategyId, company } }),
    'add company',
    [201],
  )
  return body.customerCompanyId
}

export async function createChampion(
  request: APIRequestContext,
  token: string,
  fixture: OutreachFixture,
  companyName: string,
): Promise<{ companyId: string; prospectId: string; personId: string }> {
  const companyId = await addCompany(request, token, fixture, {
    name: companyName,
    websiteUrl: `https://${companyName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.example.com`,
    industry: 'logistics',
    country: 'DE',
    headcount: 640,
  })
  await json(
    await apiRequest(request, 'POST', '/api/prospects/facts', {
      token,
      data: {
        customerCompanyId: companyId,
        strategyId: fixture.strategyId,
        key: 'expansion',
        value: 'Opening a new hub in Hamburg',
        sourceUrl: 'https://example.com/press/hub',
        observedAt: new Date().toISOString().slice(0, 10),
        origin: 'human',
      },
    }),
    'record confirmed fact',
    [201],
  )
  const seat = await json<{ prospectId: string; customerPersonId: string }>(
    await apiRequest(request, 'POST', '/api/prospects/seats', {
      token,
      data: { customerCompanyId: companyId, strategyId: fixture.strategyId, rank: 1, seatTitle: 'COO', person: { firstName: 'Anna', lastName: `Champion ${fixture.stamp}` } },
    }),
    'set seat',
    [201],
  )
  fixture.personIds.push(seat.customerPersonId)
  await apiRequest(request, 'POST', `/api/prospects/prospects/${seat.prospectId}/take-over`, { token, data: { reason: 'BizDev agents integration test owner' } })
  return { companyId, prospectId: seat.prospectId, personId: seat.customerPersonId }
}

export async function deleteCompanies(request: APIRequestContext, token: string, companyIds: Iterable<string>): Promise<void> {
  for (const companyId of companyIds) await deleteEntityIfExists(request, token, '/api/customers/companies', companyId)
}

export async function deletePeopleOfCompany(request: APIRequestContext, token: string, companyId: string): Promise<void> {
  const seats = await listItems<{ customerPersonId: string }>(request, token, `/api/prospects/seats?customerCompanyId=${companyId}&pageSize=20`).catch(() => [])
  for (const seat of seats) await deleteEntityIfExists(request, token, '/api/customers/people', seat.customerPersonId)
}
