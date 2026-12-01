const recordPipelineUpdate = jest.fn(async () => ({}))
const notifyDraftReady = jest.fn(async () => 1)

jest.mock('../lib/projection', () => {
  const actual = jest.requireActual('../lib/projection')
  return { ...actual, recordPipelineUpdate: (...args: unknown[]) => recordPipelineUpdate(...(args as [])) }
})
jest.mock('../lib/notify', () => ({ notifyDraftReady: (...args: unknown[]) => notifyDraftReady(...(args as [])) }))

import type { CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import type { AgentCommandDeps } from '../lib/agentCommands'
import { buildDrafterInput } from '../lib/drafting'
import { createDraftFinalizeFunction, createDraftPrepareFunction, type WorkflowFunctionDeps } from '../lib/workflowFunctions'
import type { BizdevPeers } from '../lib/peers'

const TENANT = '11111111-1111-4111-8111-111111111111'
const ORG = '22222222-2222-4222-8222-222222222222'
const PROSPECT = '33333333-3333-4333-8333-333333333333'
const HOOK = '44444444-4444-4444-8444-444444444444'
const FACT = '55555555-5555-4555-8555-555555555555'
const AGENT_USER = '66666666-6666-4666-8666-666666666666'
const OWNER = '77777777-7777-4777-8777-777777777777'
const FIGURES = [{ key: 'dispatch_time', label: 'Dispatch planning time', value: '-32', unit: '%' }]

const context = { workflowInstance: { id: '88888888-8888-4888-8888-888888888888', tenantId: TENANT, organizationId: ORG, metadata: { initiatedBy: OWNER } } }

function prospectSummary(patch: Record<string, unknown> = {}) {
  return {
    id: PROSPECT,
    strategyId: 's',
    customerPersonId: 'person',
    customerCompanyId: 'company',
    personName: 'Anna Example',
    companyName: 'Example GmbH',
    ownerUserId: OWNER,
    operatorUserId: null,
    warmthLevel: 'connected',
    band: 'hot',
    nextAction: 'connect',
    ...patch,
  }
}

function makeDeps(options: { match?: unknown; facts?: unknown[] } = {}) {
  const executed: Array<{ commandId: string; input: Record<string, unknown>; ctx: CommandRuntimeContext }> = []
  const commands: AgentCommandDeps = {
    getCommand: (commandId) => ({ commandId, requiredFeatures: ['outreach.drafts.create'] }),
    isEnabled: async () => true,
    resolvePrincipal: async () => ({ userId: AGENT_USER, enabled: true }),
    hasFeatures: async () => true,
    execute: async <T,>(commandId: string, input: Record<string, unknown>, ctx: CommandRuntimeContext) => {
      executed.push({ commandId, input, ctx })
      return { id: 'draft-1' } as T
    },
  }
  const peers = {
    playbooks: {
      getHook: async () => ({ id: HOOK, title: 'Dispatch automation', caseSummary: null, publishedCaseUrl: null, messageTemplate: null, publishedFigures: FIGURES }),
      getStrategy: async () => null,
      getCurrentVersion: async () => null,
    },
    matcher: {
      match: async () =>
        options.match ?? {
          hook: { id: HOOK, title: 'Dispatch automation' },
          reason: { useWhen: [{ field: 'company.industry', operator: 'in', expected: ['logistics'], actual: 'logistics', passed: true }], dontUseWhen: [] },
          rejected: [],
          closestRejection: null,
        },
    },
    prospects: {
      getProspect: async () => prospectSummary(),
      getMatchContext: async () => ({ strategyId: 's', prospectId: PROSPECT, context: { person: { seat: 'COO' } }, factIds: {} }),
      listConfirmedFacts: async () =>
        options.facts ?? [{ id: FACT, customerCompanyId: 'company', key: 'trigger:new_coo', value: 'New COO', observedAt: '2026-10-20', sourceUrl: 'https://example.com', status: 'confirmed' }],
    },
  } as unknown as BizdevPeers
  const em = { findOne: async () => null }
  const deps: WorkflowFunctionDeps = {
    container: { resolve: () => null as never },
    em: () => em as never,
    peers: () => peers,
    commands: () => commands,
    now: () => new Date('2026-11-30T10:00:00Z'),
  }
  return { deps, executed }
}

function prepared() {
  return {
    shouldDraft: true,
    subjectLabel: 'Anna',
    agentInput: buildDrafterInput({
      prospectId: PROSPECT,
      personName: 'Anna',
      seatTitle: 'COO',
      companyName: 'Example',
      warmthLevel: null,
      nextAction: 'connect',
      channel: 'linkedin_connection_note',
      hook: { id: HOOK, title: 'Dispatch automation', caseSummary: null, publishedCaseUrl: null, messageTemplate: null, figures: FIGURES },
      matchReason: 'industry ✓',
      facts: [{ id: FACT, key: 'trigger:new_coo', value: 'New COO', observedAt: '2026-10-20', sourceUrl: 'https://example.com' }],
    }),
    hookId: HOOK,
    channel: 'linkedin_connection_note',
    confirmedFactIds: [FACT],
    band: 'hot',
    nextAction: 'connect',
    recipients: [OWNER],
    personName: 'Anna',
    hookTitle: 'Dispatch automation',
  }
}

const bad = { subject: null, body: 'Hi Anna, a carrier cut planning time by 45%. Talk?', factsUsed: [FACT], figuresUsed: [] }
const good = { subject: null, body: 'Hi Anna, congrats on the new role. A carrier cut planning time by 32%. Talk?', factsUsed: [FACT], figuresUsed: ['-32%'] }

beforeEach(() => {
  recordPipelineUpdate.mockClear()
  notifyDraftReady.mockClear()
})

describe('bizdev.draft workflow functions', () => {
  it('stops with a No hook fits projection when the matcher finds no hook', async () => {
    const { deps } = makeDeps({
      match: { hook: null, reason: { useWhen: [], dontUseWhen: [] }, rejected: [], closestRejection: { hookId: HOOK, title: 'Dispatch', failedOn: 'use_when', trace: [] } },
    })
    const result = await createDraftPrepareFunction(deps)({ prospectId: PROSPECT }, context)
    expect(result.shouldDraft).toBe(false)
    const statuses = recordPipelineUpdate.mock.calls.map((call) => (call as unknown[])[3] as { status: string; lastDraftBand?: string })
    expect(statuses.at(-1)).toEqual(expect.objectContaining({ status: 'no_hook', lastDraftBand: 'hot' }))
  })

  it('prepares the drafter input from confirmed facts only', async () => {
    const { deps } = makeDeps()
    const result = await createDraftPrepareFunction(deps)({ prospectId: PROSPECT }, context)
    expect(result.shouldDraft).toBe(true)
    if (!result.shouldDraft) return
    expect(result.agentInput.facts.map((fact) => fact.id)).toEqual([FACT])
    expect(result.channel).toBe('linkedin_connection_note')
  })

  it('repairs once, then records Draft failed without creating a draft', async () => {
    const { deps, executed } = makeDeps()
    const finalize = createDraftFinalizeFunction(deps)
    const first = await finalize({ prospectId: PROSPECT, attempt: 1, prepared: prepared(), result: bad }, context)
    expect(first.needsRepair).toBe(true)
    expect(first.repairInput?.repair?.error).toContain('45%')
    const second = await finalize({ prospectId: PROSPECT, attempt: 2, prepared: prepared(), result: bad }, context)
    expect(second).toEqual(expect.objectContaining({ needsRepair: false, draftId: null }))
    expect(executed).toHaveLength(0)
    const last = recordPipelineUpdate.mock.calls.at(-1) as unknown[]
    expect(last[3]).toEqual(expect.objectContaining({ status: 'draft_failed', errorMessage: expect.stringMatching(/^Draft failed: /) }))
  })

  it('creates the draft through outreach.draft.create as the drafter on behalf of the initiator', async () => {
    const { deps, executed } = makeDeps()
    const result = await createDraftFinalizeFunction(deps)({ prospectId: PROSPECT, attempt: 2, prepared: prepared(), result: good }, context)
    expect(result).toEqual(expect.objectContaining({ needsRepair: false, draftId: 'draft-1' }))
    expect(executed[0].commandId).toBe('outreach.draft.create')
    expect(executed[0].input).toEqual(expect.objectContaining({ prospectId: PROSPECT, hookId: HOOK, factsUsed: [FACT], origin: 'agent' }))
    expect(executed[0].ctx.runAs).toEqual({ actorUserId: AGENT_USER, onBehalfOfUserId: OWNER, source: 'agent' })
    expect(notifyDraftReady).toHaveBeenCalledTimes(1)
  })

  it('treats a concurrent active draft as already drafted, not as a failure', async () => {
    const { deps } = makeDeps()
    const original = deps.commands
    deps.commands = () => ({
      ...original(),
      execute: async () => {
        throw new CrudHttpError(409, { error: 'outreach.errors.activeDraftExists', code: 'active_draft_exists' })
      },
    })
    const result = await createDraftFinalizeFunction(deps)({ prospectId: PROSPECT, attempt: 1, prepared: prepared(), result: good }, context)
    expect(result.failure).toBeNull()
    const last = recordPipelineUpdate.mock.calls.at(-1) as unknown[]
    expect(last[3]).toEqual(expect.objectContaining({ status: 'skipped', step: 'draft_exists' }))
  })
})
