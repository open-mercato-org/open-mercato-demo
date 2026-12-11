import { createHash } from 'node:crypto'
import { SELENA_DEMO_CURRENCY } from './constants'
import { SELENA_COMMUNICATOR_AGENT_ID, SELENA_DECIDER_AGENT_ID, SELENA_RESEARCHER_AGENT_ID } from './workflowCommands'

export const SELENA_KPI_HISTORY_TRIGGER = 'selena_demo.kpi_history'
export const SELENA_KPI_HISTORY_MODEL = 'gpt-6.1-sol'
export const SELENA_AUTO_REPLY_RULE = 'rule:selena_demo.auto_reply_low_value'

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const SLA_HOURS = 48
const PROMPT_FIX_DAYS_AGO = 42
const CONTEXT_TRIM_DAYS_AGO = 55

export type SimulatedRun = {
  id: string
  agentId: string
  stepId: string
  agentType: 'researcher' | 'decision_maker' | 'action'
  resultKind: 'research' | 'proposal'
  inputTokens: number
  outputTokens: number
  costMicros: number
  latencyMs: number
  confidence: number | null
  createdAt: Date
}

export type SimulatedDisposition = 'pending' | 'approved' | 'auto_approved' | 'edited' | 'rejected'

export type SimulatedProposal = {
  id: string
  runId: string
  disposition: SimulatedDisposition
  decidedBy: 'user' | 'rule' | null
  confidence: number
  createdAt: Date
  decidedAt: Date | null
  correction: { action: 'edit' | 'reject'; reason: string } | null
}

export type SimulatedClaimCase = {
  processInstanceId: string
  workflowInstanceId: string
  idempotencyKey: string
  claimNumber: string
  valueMinor: number
  currency: string
  facets: Record<string, string>
  status: 'completed' | 'failed' | 'waiting_on_you'
  openedAt: Date
  completedAt: Date | null
  milestones: Array<{ key: string; at: Date }>
  currentStage: string
  runs: SimulatedRun[]
  proposal: SimulatedProposal | null
}

const COLD_EDIT_REASONS = [
  'Reply ignores the low installation temperature; the foam is rated from 5 °C',
  'Remedy should be re-application guidance for cold conditions, not a replacement',
]
const EDIT_REASONS = [
  'Missing lot number reference in the reply',
  'Tone too formal for a long-standing installer',
  'Wrong replacement SKU in the reply',
]
const REJECT_REASONS = [
  'Proposed status contradicts the lab result',
  'Transport damage belongs to the carrier claim, not warranty',
]

function deterministicUuid(seed: string): string {
  const hex = createHash('sha256').update(seed).digest('hex')
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16)
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}

function createRandom(seed: string): () => number {
  let state = parseInt(createHash('sha256').update(seed).digest('hex').slice(0, 8), 16) >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let mixed = state
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1)
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61)
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296
  }
}

function pick<T extends string>(random: () => number, weighted: ReadonlyArray<readonly [T, number]>): T {
  const total = weighted.reduce((sum, [, weight]) => sum + weight, 0)
  let roll = random() * total
  for (const [value, weight] of weighted) {
    roll -= weight
    if (roll <= 0) return value
  }
  return weighted[weighted.length - 1][0]
}

function between(random: () => number, min: number, max: number): number {
  return min + random() * (max - min)
}

function runCost(inputTokens: number, outputTokens: number): number {
  return Math.round(inputTokens * 1.25 + outputTokens * 6.5)
}

function chooseDisposition(random: () => number, flags: { cold: boolean; fixed: boolean; autoEligible: boolean }): SimulatedDisposition {
  const reject = flags.cold ? (flags.fixed ? 0.05 : 0.15) : 0.03
  const edit = flags.cold ? (flags.fixed ? 0.3 : 0.6) : flags.fixed ? 0.1 : 0.22
  const auto = flags.autoEligible ? (flags.fixed ? 0.4 : 0.2) : 0
  const roll = random()
  if (roll < reject) return 'rejected'
  if (roll < reject + edit) return 'edited'
  if (roll < reject + edit + auto) return 'auto_approved'
  return 'approved'
}

export function buildSimulatedClaimCases(params: { orgKey: string; count: number; now: Date; claimPrefix: string }): SimulatedClaimCase[] {
  const cases: SimulatedClaimCase[] = []
  for (let index = 0; index < params.count; index += 1) {
    const key = `${SELENA_KPI_HISTORY_TRIGGER}:${params.orgKey}:${index}`
    const random = createRandom(key)
    const daysAgo = 1.5 + (index / params.count) * 86 + random()
    const opened = new Date(params.now.getTime() - daysAgo * DAY)
    opened.setUTCHours(7 + Math.floor(random() * 9), Math.floor(random() * 60), 0, 0)
    if (opened.getTime() > params.now.getTime() - HOUR) opened.setTime(params.now.getTime() - 2 * HOUR)

    const channel = pick(random, [['api', 0.45], ['email', 0.3], ['staff', 0.25]] as const)
    const installTemp = pick(random, [['5–35 °C', 0.68], ['below 5 °C', 0.22], ['above 35 °C', 0.1]] as const)
    const productLine = pick(random, [['FOAM-PRO65', 0.45], ['FOAM-WINTER', 0.3], ['SEAL-SIL', 0.25]] as const)
    const reasonCode = pick(random, [['warranty-defect', 0.82], ['transport-damage', 0.18]] as const)
    const valueEur = Math.min(1200, Math.round(60 + Math.exp(random() * 2.6) * 25))
    const priority = valueEur > 350 ? 'high' : 'normal'
    const cold = installTemp === 'below 5 °C'
    const fixed = daysAgo < PROMPT_FIX_DAYS_AGO
    const gateRetry = random() < (priority === 'high' ? 0.4 : 0.07)
    const disposition = chooseDisposition(random, { cold, fixed, autoEligible: !cold && priority === 'normal' && reasonCode === 'warranty-defect' })

    const at = (hours: number) => new Date(opened.getTime() + hours * HOUR)
    const jitter = between(random, 0.6, 1.4)
    const decisionWait =
      ({ api: 6, staff: 9, email: 26 } as const)[channel] * jitter +
      (cold ? (fixed ? 6 : 18) : 0) +
      (disposition === 'rejected' ? 20 : 0) +
      (gateRetry ? 4 : 0)
    const analysisAt = 0.05 + random() * 0.05
    const proposalAt = analysisAt + 0.05 + (gateRetry ? 0.08 : 0)
    const decisionAt = proposalAt + (disposition === 'auto_approved' ? 0.02 : decisionWait)
    const communicationAt = decisionAt + between(random, 0.3, 2) + (disposition === 'edited' ? 4 : 0)
    const closureAt = communicationAt + between(random, 0.5, 5)

    const open = daysAgo < 3 && random() < 0.6
    const failed = !open && random() < 0.03
    const status: SimulatedClaimCase['status'] = open ? 'waiting_on_you' : failed ? 'failed' : 'completed'

    const researcherInput = Math.round((daysAgo > CONTEXT_TRIM_DAYS_AGO ? 15_000 : 9_000) * between(random, 0.85, 1.15))
    const researcherOutput = Math.round(980 * between(random, 0.85, 1.2))
    const runs: SimulatedRun[] = [
      {
        id: deterministicUuid(`${key}:run:researcher`),
        agentId: SELENA_RESEARCHER_AGENT_ID,
        stepId: 'analysis',
        agentType: 'researcher',
        resultKind: 'research',
        inputTokens: researcherInput,
        outputTokens: researcherOutput,
        costMicros: runCost(researcherInput, researcherOutput),
        latencyMs: Math.round(between(random, 20_000, 30_000)),
        confidence: null,
        createdAt: at(analysisAt),
      },
    ]
    const deciderAttempts = gateRetry ? 2 : 1
    for (let attempt = 0; attempt < deciderAttempts; attempt += 1) {
      const inputTokens = Math.round((2_750 + (cold ? 600 : 0) + attempt * 900) * between(random, 0.9, 1.1))
      const outputTokens = Math.round(360 * between(random, 0.9, 1.2))
      runs.push({
        id: deterministicUuid(`${key}:run:decider:${attempt}`),
        agentId: SELENA_DECIDER_AGENT_ID,
        stepId: 'decide',
        agentType: 'decision_maker',
        resultKind: 'research',
        inputTokens,
        outputTokens,
        costMicros: runCost(inputTokens, outputTokens),
        latencyMs: Math.round(between(random, 8_000, 15_000)),
        confidence: null,
        createdAt: at(proposalAt - (deciderAttempts - attempt - 1) * 0.08),
      })
    }

    let proposal: SimulatedProposal | null = null
    if (!failed && (!open || random() < 0.5)) {
      const inputTokens = Math.round(5_200 * between(random, 0.9, 1.1))
      const outputTokens = Math.round(1_000 * between(random, 0.7, 1.45))
      const communicator: SimulatedRun = {
        id: deterministicUuid(`${key}:run:communicator`),
        agentId: SELENA_COMMUNICATOR_AGENT_ID,
        stepId: 'communicate',
        agentType: 'action',
        resultKind: 'proposal',
        inputTokens,
        outputTokens,
        costMicros: runCost(inputTokens, outputTokens),
        latencyMs: Math.round(between(random, 15_000, 28_000)),
        confidence: Math.round(between(random, cold ? 0.78 : 0.88, 0.98) * 100) / 100,
        createdAt: at(open ? proposalAt + 0.2 : decisionAt + 0.1),
      }
      runs.push(communicator)
      const decided = !open
      const finalDisposition: SimulatedDisposition = decided ? disposition : 'pending'
      const reasons = finalDisposition === 'rejected' ? REJECT_REASONS : cold ? COLD_EDIT_REASONS : EDIT_REASONS
      proposal = {
        id: deterministicUuid(`${key}:proposal`),
        runId: communicator.id,
        disposition: finalDisposition,
        decidedBy: !decided ? null : finalDisposition === 'auto_approved' ? 'rule' : 'user',
        confidence: communicator.confidence ?? 0.9,
        createdAt: communicator.createdAt,
        decidedAt: decided ? at(communicationAt) : null,
        correction:
          finalDisposition === 'edited' || finalDisposition === 'rejected'
            ? { action: finalDisposition === 'edited' ? 'edit' : 'reject', reason: reasons[Math.floor(random() * reasons.length)] }
            : null,
      }
    }

    const timeline: Array<[string, number]> = [
      ['intake', 0.02],
      ['analysis', analysisAt],
      ['proposal', proposalAt],
    ]
    if (!open && !failed) timeline.push(['decision', decisionAt], ['communication', communicationAt], ['closure', closureAt])
    const milestones = timeline.map(([milestone, hours]) => ({ key: milestone, at: at(hours) }))
    const completedAt = status === 'waiting_on_you' ? null : status === 'failed' ? at(proposalAt + between(random, 0.5, 3)) : at(closureAt)

    cases.push({
      processInstanceId: deterministicUuid(`${key}:process`),
      workflowInstanceId: deterministicUuid(`${key}:workflow`),
      idempotencyKey: key,
      claimNumber: `${params.claimPrefix}-H${String(index + 1).padStart(4, '0')}`,
      valueMinor: valueEur * 100,
      currency: SELENA_DEMO_CURRENCY,
      facets: {
        claimType: 'warranty',
        channel,
        priority,
        reasonCode,
        productLine,
        installTemperature: installTemp,
        slaDueAt: new Date(opened.getTime() + SLA_HOURS * HOUR).toISOString(),
      },
      status,
      openedAt: opened,
      completedAt,
      milestones,
      currentStage: open ? (proposal ? 'communicate' : 'decide') : 'communicate',
      runs,
      proposal,
    })
  }
  return cases
}
