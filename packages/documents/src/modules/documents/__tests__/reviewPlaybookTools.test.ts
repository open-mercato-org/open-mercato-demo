type Row = Record<string, unknown>

const TENANT_ID = '11111111-1111-4111-8111-111111111111'
const ORGANIZATION_ID = '22222222-2222-4222-8222-222222222222'
const USER_ID = '33333333-3333-4333-8333-333333333333'
const PLAYBOOK_ID = '77777777-7777-4777-8777-777777777777'
const RULE_ID = '66666666-6666-4666-8666-666666666666'
const NEW_RULE_ID = '55555555-5555-4555-8555-555555555555'
const UPDATED_AT = '2026-11-12T10:00:00.000Z'

const state: {
  playbooks: Row[]
  rules: Row[]
  calls: Array<{ route: string; method: string; url: string; body: Row | null }>
  writeStatus: number
} = { playbooks: [], rules: [], calls: [], writeStatus: 200 }

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

async function readBody(request: Request): Promise<Row | null> {
  const text = await request.text()
  return text ? (JSON.parse(text) as Row) : null
}

jest.mock('../api/review-playbooks/route', () => ({
  GET: jest.fn(async (request: Request) => {
    const url = new URL(request.url)
    state.calls.push({ route: 'playbooks', method: 'GET', url: request.url, body: null })
    const id = url.searchParams.get('id')
    const code = url.searchParams.get('code')
    const items = state.playbooks.filter((row) => (!id || row.id === id) && (!code || row.code === code))
    return json({ items, total: items.length })
  }),
  POST: jest.fn(),
  PUT: jest.fn(),
}))

jest.mock('../api/review-rules/route', () => ({
  GET: jest.fn(async (request: Request) => {
    const url = new URL(request.url)
    state.calls.push({ route: 'rules', method: 'GET', url: request.url, body: null })
    const id = url.searchParams.get('id')
    const playbookId = url.searchParams.get('playbookId')
    const activeOnly = url.searchParams.get('isActive') === 'true'
    const items = state.rules.filter((row) => (
      row.playbookId === playbookId && (!id || row.id === id) && (!activeOnly || row.isActive === true)
    ))
    return json({ items, total: items.length })
  }),
  POST: jest.fn(async (request: Request) => {
    const body = await readBody(request)
    state.calls.push({ route: 'rules', method: 'POST', url: request.url, body })
    if (state.writeStatus !== 200) return json({ error: 'Forbidden' }, state.writeStatus)
    state.rules.push({ ...body, id: NEW_RULE_ID, updatedAt: UPDATED_AT })
    return json({ id: NEW_RULE_ID, playbookId: PLAYBOOK_ID, updatedAt: UPDATED_AT, playbookVersion: 3 }, 201)
  }),
  PUT: jest.fn(async (request: Request) => {
    const body = await readBody(request)
    state.calls.push({ route: 'rules', method: 'PUT', url: request.url, body })
    const index = state.rules.findIndex((row) => row.id === body?.id)
    const { expectedUpdatedAt: _expected, ...changes } = body ?? {}
    state.rules[index] = { ...state.rules[index], ...changes }
    return json({ id: body?.id, playbookId: PLAYBOOK_ID, updatedAt: UPDATED_AT, playbookVersion: 4 })
  }),
}))

jest.mock('@open-mercato/shared/lib/i18n/server', () => ({
  resolveTranslations: jest.fn(async () => ({
    translate: (key: string, fallback: string, params?: Record<string, string>) =>
      Object.entries(params ?? {}).reduce((text, [name, value]) => text.replace(`{${name}}`, value), fallback ?? key),
  })),
}))

import {
  createReviewRule,
  listReviewPlaybooks,
  listReviewRules,
  previewCreateReviewRule,
  previewUpdateReviewRule,
  reviewPlaybookTools,
  updateReviewRule,
} from '../lib/reviewPlaybookTools'
import type { DocumentsToolContext } from '../lib/reviewToolSupport'

const ctx = {
  tenantId: TENANT_ID,
  organizationId: ORGANIZATION_ID,
  userId: USER_ID,
  userFeatures: ['documents.*'],
  isSuperAdmin: false,
  container: { resolve: jest.fn() },
} as unknown as DocumentsToolContext

function rule(overrides: Row = {}): Row {
  return {
    id: RULE_ID,
    playbookId: PLAYBOOK_ID,
    code: 'NDA-3.1',
    title: 'Confidentiality term',
    topic: 'Obligations',
    position: 'Five years from each disclosure.',
    preferredWording: null,
    severity: 'blocking',
    sortOrder: 20,
    isActive: true,
    updatedAt: UPDATED_AT,
    ...overrides,
  }
}

beforeEach(() => {
  state.playbooks = [{ id: PLAYBOOK_ID, code: 'nda-standard', name: 'Standard NDA', description: null, version: 2, isActive: true }]
  state.rules = [rule(), rule({ id: '44444444-4444-4444-8444-444444444444', code: 'NDA-6.4', sortOrder: 120, isActive: false })]
  state.calls = []
  state.writeStatus = 200
})

describe('review playbook tools', () => {
  it('registers read tools and approval-gated write tools behind the manage feature', () => {
    const byName = Object.fromEntries(reviewPlaybookTools.map((tool) => [tool.name, tool]))
    expect(byName['documents.list_review_playbooks'].isMutation).toBe(false)
    expect(byName['documents.list_review_rules'].isMutation).toBe(false)
    for (const name of ['documents.create_review_rule', 'documents.update_review_rule']) {
      expect(byName[name].isMutation).toBe(true)
      expect(byName[name].requiredFeatures).toContain('documents.review_playbooks.manage')
      expect(typeof byName[name].loadBeforeRecord).toBe('function')
    }
  })

  it('lists playbooks and the active rules of a playbook found by code', async () => {
    const playbooks = await listReviewPlaybooks({}, ctx)
    expect(playbooks.playbooks).toEqual([expect.objectContaining({ code: 'nda-standard', version: 2 })])
    const result = await listReviewRules({ playbookCode: 'nda-standard' }, ctx)
    expect(result.playbook.id).toBe(PLAYBOOK_ID)
    expect(result.rules.map((item) => item.code)).toEqual(['NDA-3.1'])
  })

  it('fails with a clear message for an unknown playbook', async () => {
    await expect(listReviewRules({ playbookCode: 'missing' }, ctx)).rejects.toThrow('Review playbook not found.')
    await expect(listReviewRules({}, ctx)).rejects.toThrow('Name the playbook by id or code.')
  })

  it('adds a rule after the last one through the rules route', async () => {
    const input = {
      playbookCode: 'nda-standard',
      code: 'NDA-7.1',
      title: 'No non-compete',
      topic: 'Restrictive covenants',
      position: 'The NDA must not restrict either party from competing.',
      severity: 'blocking' as const,
    }
    const preview = await previewCreateReviewRule(input, ctx)
    expect(preview.after).toMatchObject({ code: 'NDA-7.1', sortOrder: 130, severity: 'blocking' })
    expect(state.calls.some((call) => call.method === 'POST')).toBe(false)

    const result = await createReviewRule(input, ctx)
    const post = state.calls.find((call) => call.method === 'POST')
    expect(post?.body).toMatchObject({ playbookId: PLAYBOOK_ID, code: 'NDA-7.1', sortOrder: 130, isActive: true })
    expect(result).toMatchObject({ recordId: NEW_RULE_ID, playbook: { version: 3 }, rule: { code: 'NDA-7.1' } })
  })

  it('refuses a duplicate rule code before writing', async () => {
    await expect(createReviewRule({
      playbookId: PLAYBOOK_ID,
      code: 'nda-3.1',
      title: 'Duplicate',
      position: 'x',
      severity: 'info',
    }, ctx)).rejects.toThrow('A rule with code nda-3.1 already exists in this playbook.')
    expect(state.calls.some((call) => call.method === 'POST')).toBe(false)
  })

  it('surfaces a route refusal such as missing permissions', async () => {
    state.writeStatus = 403
    await expect(createReviewRule({
      playbookId: PLAYBOOK_ID,
      code: 'NDA-9.9',
      title: 'Any',
      position: 'x',
      severity: 'info',
    }, ctx)).rejects.toThrow('Forbidden')
  })

  it('changes only the given fields with the optimistic lock version', async () => {
    const input = { playbookId: PLAYBOOK_ID, ruleId: RULE_ID, severity: 'warning' as const, isActive: false }
    const preview = await previewUpdateReviewRule(input, ctx)
    expect(preview.before).toEqual({ severity: 'blocking', isActive: true })
    expect(preview.after).toEqual({ severity: 'warning', isActive: false })
    expect(preview.recordVersion).toBe(UPDATED_AT)

    const result = await updateReviewRule(input, ctx)
    const put = state.calls.find((call) => call.method === 'PUT')
    expect(put?.body).toEqual({ id: RULE_ID, severity: 'warning', isActive: false, expectedUpdatedAt: UPDATED_AT })
    expect(result).toMatchObject({ playbook: { version: 4 }, rule: { severity: 'warning', isActive: false } })
  })

  it('refuses an update without any change', async () => {
    await expect(updateReviewRule({ playbookId: PLAYBOOK_ID, ruleId: RULE_ID }, ctx)).rejects.toThrow('Name at least one field to change.')
  })
})
