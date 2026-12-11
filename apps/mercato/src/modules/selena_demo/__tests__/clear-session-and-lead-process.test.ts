import { SELENA_CLEAR_SESSION_STEPS } from '../lib/clearSession'
import {
  buildLeadProcessDefinitionInput,
  buildSimulatedLeadCases,
  LEAD_HEALTH_CHECK_AGENT_ID,
  LEAD_MODEL_RATES,
  leadRunCostMicros,
} from '../lib/leadProcess'

describe('selena demo clear-session steps', () => {
  it('binds one parameter per placeholder and always scopes by the demo tenant', () => {
    for (const step of SELENA_CLEAR_SESSION_STEPS) {
      expect((step.where.match(/\?/g) ?? []).length).toBe(step.slots.length)
      expect(step.slots).toContain('tenant')
      expect(step.table).toMatch(/^[a-z_]+$/)
    }
  })

  it('keeps the seeded historical claims out of the claim selection', () => {
    const claimStep = SELENA_CLEAR_SESSION_STEPS.find((step) => step.table === 'warranty_claims')
    expect(claimStep?.where).toContain("not like 'HIST-%'")
  })

  it('deletes children before the rows they point at', () => {
    const order = SELENA_CLEAR_SESSION_STEPS.map((step) => step.table)
    expect(order.indexOf('agent_proposals')).toBeLessThan(order.indexOf('agent_runs'))
    expect(order.indexOf('user_tasks')).toBeLessThan(order.indexOf('workflow_instances'))
    expect(order.indexOf('warranty_claim_lines')).toBeLessThan(order.indexOf('warranty_claims'))
    expect(order.indexOf('message_recipients')).toBeLessThan(order.indexOf('messages'))
  })
})

describe('lead qualification process', () => {
  const now = new Date('2026-12-11T10:00:00Z')

  it('defines goals and KPIs that pass the process definition schema', () => {
    const input = buildLeadProcessDefinitionInput()
    expect(input.goal).toBeTruthy()
    expect(input.kpis?.length).toBeGreaterThanOrEqual(8)
    expect(input.triggers).toEqual([])
  })

  it('simulates the same history for the same seed', () => {
    const first = buildSimulatedLeadCases({ orgKey: 'pl', count: 40, now })
    const second = buildSimulatedLeadCases({ orgKey: 'pl', count: 40, now })
    expect(second).toEqual(first)
  })

  it('prices every run with the catalog rates of its model', () => {
    const cases = buildSimulatedLeadCases({ orgKey: 'pl', count: 60, now })
    for (const run of cases.flatMap((simulated) => simulated.runs)) {
      expect(Object.keys(LEAD_MODEL_RATES)).toContain(run.model)
      expect(run.costMicros).toBe(leadRunCostMicros(run.model, run.inputTokens, run.outputTokens))
    }
  })

  it('links every proposal to a health check run of the same case', () => {
    const cases = buildSimulatedLeadCases({ orgKey: 'pl', count: 60, now })
    for (const simulated of cases) {
      if (!simulated.proposal) continue
      const run = simulated.runs.find((candidate) => candidate.id === simulated.proposal?.runId)
      expect(run?.agentId).toBe(LEAD_HEALTH_CHECK_AGENT_ID)
    }
  })

  it('opens no case on a weekend', () => {
    const cases = buildSimulatedLeadCases({ orgKey: 'pl', count: 300, now })
    expect(cases.some((simulated) => [0, 6].includes(simulated.openedAt.getUTCDay()))).toBe(false)
  })
})
