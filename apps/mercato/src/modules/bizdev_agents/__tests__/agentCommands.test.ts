import type { CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { AgentCommandRefusedError, executeAsAgent, type AgentCommandDeps } from '../lib/agentCommands'
import { AGENT_PRINCIPAL_FEATURES } from '../lib/principals'
import { AGENT_FORBIDDEN_FEATURES, COMPANY_SCOUT_AGENT_ID, MESSAGE_DRAFTER_AGENT_ID } from '../data/constants'

const scope = { tenantId: '11111111-1111-4111-8111-111111111111', organizationId: '22222222-2222-4222-8222-222222222222' }
const AGENT_USER = '33333333-3333-4333-8333-333333333333'
const HUMAN = '44444444-4444-4444-8444-444444444444'
const container = { resolve: () => null as never }

function deps(overrides: Partial<AgentCommandDeps> = {}) {
  const calls: Array<{ commandId: string; input: Record<string, unknown>; ctx: CommandRuntimeContext }> = []
  const value: AgentCommandDeps = {
    getCommand: (commandId) =>
      commandId === 'outreach.draft.create'
        ? { commandId, requiredFeatures: ['outreach.drafts.create'] }
        : commandId === 'prospects.company.add'
          ? { commandId, requiredFeatures: ['prospects.companies.manage'] }
          : null,
    isEnabled: async () => true,
    resolvePrincipal: async () => ({ userId: AGENT_USER, enabled: true }),
    hasFeatures: async () => true,
    execute: async <T,>(commandId: string, input: Record<string, unknown>, ctx: CommandRuntimeContext) => {
      calls.push({ commandId, input, ctx })
      return { id: 'draft-1' } as T
    },
    ...overrides,
  }
  return { value, calls }
}

describe('agent writes through workflow-safe commands', () => {
  it('runs as the agent principal on behalf of the human, scoped to the tenant', async () => {
    const { value, calls } = deps()
    await executeAsAgent(container, value, {
      scope,
      agentId: MESSAGE_DRAFTER_AGENT_ID,
      onBehalfOfUserId: HUMAN,
      commandId: 'outreach.draft.create',
      input: { prospectId: 'p' },
    })
    expect(calls).toHaveLength(1)
    expect(calls[0].ctx.runAs).toEqual({ actorUserId: AGENT_USER, onBehalfOfUserId: HUMAN, source: 'agent' })
    expect(calls[0].ctx.auth?.sub).toBe(AGENT_USER)
    expect(calls[0].input).toEqual({ prospectId: 'p', tenantId: scope.tenantId, organizationId: scope.organizationId })
  })

  it.each(['outreach.draft.approve', 'outreach.touch.log', 'outreach.touch.record_outcome'])('refuses %s with 403', async (commandId) => {
    const { value, calls } = deps()
    const run = executeAsAgent(container, value, { scope, agentId: MESSAGE_DRAFTER_AGENT_ID, onBehalfOfUserId: HUMAN, commandId, input: {} })
    await expect(run).rejects.toBeInstanceOf(AgentCommandRefusedError)
    await expect(run).rejects.toMatchObject({ status: 403 })
    expect(calls).toHaveLength(0)
  })

  it('refuses a command of another agent, a disabled command, a missing principal and missing features', async () => {
    const other = deps()
    await expect(
      executeAsAgent(container, other.value, { scope, agentId: COMPANY_SCOUT_AGENT_ID, onBehalfOfUserId: HUMAN, commandId: 'outreach.draft.create', input: {} }),
    ).rejects.toMatchObject({ refusal: 'not_allowed_for_agent' })
    const params = { scope, agentId: MESSAGE_DRAFTER_AGENT_ID, onBehalfOfUserId: HUMAN, commandId: 'outreach.draft.create', input: {} } as const
    await expect(executeAsAgent(container, deps({ isEnabled: async () => false }).value, params)).rejects.toMatchObject({ refusal: 'not_enabled_for_tenant' })
    await expect(executeAsAgent(container, deps({ resolvePrincipal: async () => null }).value, params)).rejects.toMatchObject({ refusal: 'principal_missing' })
    await expect(executeAsAgent(container, deps({ hasFeatures: async () => false }).value, params)).rejects.toMatchObject({ refusal: 'principal_lacks_features' })
  })

  it('grants the principals no approve, touch or CRM manage feature and no wildcard', () => {
    for (const features of Object.values(AGENT_PRINCIPAL_FEATURES)) {
      for (const forbidden of AGENT_FORBIDDEN_FEATURES) expect(features).not.toContain(forbidden)
      expect(features.some((feature) => feature.endsWith('*'))).toBe(false)
    }
    expect(AGENT_PRINCIPAL_FEATURES[MESSAGE_DRAFTER_AGENT_ID]).toContain('outreach.drafts.create')
    expect(AGENT_PRINCIPAL_FEATURES[COMPANY_SCOUT_AGENT_ID]).toEqual(expect.arrayContaining(['agent_orchestrator.web_search', 'agent_orchestrator.web_fetch']))
    expect(AGENT_PRINCIPAL_FEATURES[MESSAGE_DRAFTER_AGENT_ID]).not.toContain('agent_orchestrator.web_search')
  })
})
