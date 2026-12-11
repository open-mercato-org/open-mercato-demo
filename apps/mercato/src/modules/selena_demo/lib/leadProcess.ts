import { createHash } from 'node:crypto'
import type { WorkflowDefinitionData } from '@open-mercato/core/modules/workflows/data/entities'
import { processDefinitionCreateSchema } from '@open-mercato/enterprise/modules/agent_orchestrator/data/validators'
import { SELENA_DEMO_CURRENCY, SELENA_DEMO_MODULE_ID } from './constants'

/**
 * A second, claim-independent process for showing a process that has been live
 * for about two months: inbound B2B lead qualification run by the example sales
 * agents (`agent_examples` and the orchestrator's `deals.health_check`). The
 * workflow has no trigger and is never started; the history is simulated.
 */

export const LEAD_PROCESS_NAME = 'Inbound lead qualification'
export const LEAD_WORKFLOW_ID = 'selena_demo_lead_qualification'
export const LEAD_HISTORY_TRIGGER = 'selena_demo.lead_history'
export const LEAD_AUTO_STAGE_RULE = 'rule:selena_demo.auto_stage_high_confidence'

export const LEAD_WEB_RESEARCHER_AGENT_ID = 'deals.web_researcher'
export const LEAD_COMPANY_RESEARCHER_AGENT_ID = 'deals.company_researcher'
export const LEAD_REVENUE_ESTIMATOR_AGENT_ID = 'deals.revenue_estimator'
export const LEAD_HEALTH_CHECK_AGENT_ID = 'deals.health_check'

export const LEAD_MILESTONES = [
  { key: 'intake', label: 'Intake', order: 0 },
  { key: 'research', label: 'Web research', order: 1 },
  { key: 'qualification', label: 'Qualification', order: 2 },
  { key: 'proposal', label: 'Stage proposal', order: 3 },
  { key: 'decision', label: 'Decision', order: 4 },
  { key: 'handoff', label: 'Handoff to sales', order: 5 },
] as const

/** USD per million tokens from the built-in price snapshot, so a forced recompute gives the same cost. */
export const LEAD_MODEL_RATES = {
  'gpt-6.1-terra': { input: 1, output: 5 },
  'claude-opus-5': { input: 5, output: 25 },
  'claude-sonnet-5-5': { input: 2, output: 10 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5 },
} as const

export type LeadModel = keyof typeof LEAD_MODEL_RATES

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const HISTORY_DAYS = 62
const SLA_HOURS = 24
const RESEARCHER_MODEL_SWITCH_DAYS_AGO = 38
const PLAYBOOK_FIX_DAYS_AGO = 24

export function buildLeadWorkflowDefinition(): WorkflowDefinitionData {
  const invoke = (activityId: string, agentId: string, onResult: Record<string, unknown>) => ({
    activityId,
    activityName: `Invoke ${agentId}`,
    activityType: 'INVOKE_AGENT',
    config: { agentId, input: { leadId: '{{context.leadId}}' }, onResult },
  })
  return {
    contextSchema: { input: { fields: [{ name: 'leadId', type: 'text', label: 'Lead ID', required: true }] } },
    steps: [
      { stepId: 'start', stepName: 'Lead received', stepType: 'START' },
      { stepId: 'intake', stepName: 'Intake', stepType: 'AUTOMATED', milestone: 'intake' },
      {
        stepId: 'research',
        stepName: 'Web research',
        stepType: 'AUTOMATED',
        milestone: 'research',
        activities: [invoke('invoke_web_researcher', LEAD_WEB_RESEARCHER_AGENT_ID, { alwaysAsk: true })],
      },
      {
        stepId: 'qualify',
        stepName: 'Company qualification',
        stepType: 'AUTOMATED',
        milestone: 'qualification',
        activities: [invoke('invoke_company_researcher', LEAD_COMPANY_RESEARCHER_AGENT_ID, { alwaysAsk: true })],
      },
      {
        stepId: 'propose',
        stepName: 'Pipeline stage proposal',
        stepType: 'AUTOMATED',
        milestone: 'proposal',
        activities: [invoke('invoke_health_check', LEAD_HEALTH_CHECK_AGENT_ID, { autoApproveThreshold: 0.9, autoApproveMargin: 0 })],
      },
      { stepId: 'decision', stepName: 'Sales decision', stepType: 'AUTOMATED', milestone: 'decision' },
      { stepId: 'handoff', stepName: 'Handoff to sales', stepType: 'AUTOMATED', milestone: 'handoff' },
      { stepId: 'end', stepName: 'Done', stepType: 'END' },
    ],
    transitions: [
      ['start', 'intake'],
      ['intake', 'research'],
      ['research', 'qualify'],
      ['qualify', 'propose'],
      ['propose', 'decision'],
      ['decision', 'handoff'],
      ['handoff', 'end'],
    ].map(([fromStepId, toStepId]) => ({ transitionId: `t_${fromStepId}_${toStepId}`, transitionName: toStepId, fromStepId, toStepId })),
  } as WorkflowDefinitionData
}

export function buildLeadProcessDefinitionInput() {
  return processDefinitionCreateSchema.parse({
    name: LEAD_PROCESS_NAME,
    description: 'Inbound B2B leads from the website, trade fairs and partners: web research, company qualification with a revenue estimate, a proposed pipeline stage, and the sales decision.',
    workflowMode: 'workflow',
    workflowId: LEAD_WORKFLOW_ID,
    inputSchema: { type: 'object', required: ['leadId'], properties: { leadId: { type: 'string' } } },
    triggers: [],
    milestones: LEAD_MILESTONES.map((milestone) => ({ ...milestone })),
    uiMetadata: { module: SELENA_DEMO_MODULE_ID },
    goal: 'Qualify every inbound B2B lead within one working day, hand at least half to sales on the AI proposal alone, and keep AI spend under 0.12 USD per lead.',
    kpis: [
      { id: 'sla', indicator: 'sla_attainment', target: 0.9, warnAt: 0.8, slaHours: SLA_HOURS },
      { id: 'ai_resolution', indicator: 'ai_resolution_rate', target: 0.5, warnAt: 0.35 },
      { id: 'self_service', indicator: 'self_service_rate', target: 0.3, warnAt: 0.15 },
      { id: 'e2e_time', indicator: 'e2e_resolution_time', target: 20 * HOUR, warnAt: 30 * HOUR, statistic: 'p95' },
      { id: 'cost_per_case', indicator: 'cost_per_case', target: 120_000, warnAt: 160_000, statistic: 'avg' },
      { id: 'ai_usage', indicator: 'ai_usage', target: 5, warnAt: 7, statistic: 'avg' },
      { id: 'correctness', indicator: 'correctness', target: 0.85, warnAt: 0.7 },
      { id: 'user_edits', indicator: 'max_user_edits', target: 1, warnAt: 2, statistic: 'p95' },
      { id: 'value_to_cost', indicator: 'value_to_cost', target: 5000, warnAt: 2500 },
    ],
    valueModel: { kind: 'percent_of_subject', percent: 4, currency: SELENA_DEMO_CURRENCY, label: 'Expected pipeline value (4% of the deal)' },
    enabled: true,
  })
}

export type SimulatedLeadRun = {
  id: string
  parentRunId: string | null
  agentId: string
  stepId: string
  agentType: 'researcher' | 'decision_maker'
  resultKind: 'research' | 'proposal'
  model: LeadModel
  inputTokens: number
  outputTokens: number
  costMicros: number
  latencyMs: number
  confidence: number | null
  status: 'ok' | 'error'
  errorMessage: string | null
  createdAt: Date
}

export type LeadDisposition = 'pending' | 'approved' | 'auto_approved' | 'edited' | 'rejected'

export type SimulatedLeadProposal = {
  id: string
  runId: string
  stage: string
  disposition: LeadDisposition
  decidedBy: 'user' | 'rule' | null
  confidence: number
  createdAt: Date
  decidedAt: Date | null
  correction: { action: 'edit' | 'reject'; reason: string } | null
}

export type SimulatedLeadCase = {
  processInstanceId: string
  workflowInstanceId: string
  idempotencyKey: string
  companyName: string
  valueMinor: number
  facets: Record<string, string>
  status: 'completed' | 'failed' | 'waiting_on_you'
  openedAt: Date
  completedAt: Date | null
  milestones: Array<{ key: string; at: Date }>
  currentStage: string
  runs: SimulatedLeadRun[]
  proposal: SimulatedLeadProposal | null
}

const NAME_STEMS = ['Termo', 'Dachmar', 'Izobud', 'Fasada', 'Montex', 'Oknoplast', 'Budrem', 'Hydrotech', 'Elewacja', 'Ciepłobud', 'Stropex', 'Kerambud']
const NAME_SUFFIXES = ['Sp. z o.o.', 'S.A.', 'Sp.j.', 'Group', 'Hurt', 'Serwis']
const CITIES = ['Wrocław', 'Poznań', 'Gdańsk', 'Kraków', 'Łódź', 'Lublin', 'Katowice', 'Rzeszów', 'Szczecin', 'Białystok']

const EDIT_REASONS_BEFORE_FIX = [
  'Stage too advanced: no approved budget yet',
  'Existing customer: route to the account manager, not new business',
  'Revenue band overestimated: regional reseller, not a national chain',
  'Missing a decision-maker contact before Qualified',
]
const EDIT_REASONS_AFTER_FIX = [
  'Revenue band overestimated: regional reseller, not a national chain',
  'Missing a decision-maker contact before Qualified',
]
const REJECT_REASONS = ['Competitor probing prices, not a real lead', 'Duplicate of an open lead in the CRM']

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

export function leadRunCostMicros(model: LeadModel, inputTokens: number, outputTokens: number): number {
  const rate = LEAD_MODEL_RATES[model]
  return Math.round(inputTokens * rate.input + outputTokens * rate.output)
}

function chooseDisposition(random: () => number, flags: { fixed: boolean; autoEligible: boolean }): LeadDisposition {
  const reject = 0.04
  const edit = flags.fixed ? 0.1 : 0.27
  const auto = flags.autoEligible ? 0.62 : 0
  const roll = random()
  if (roll < reject) return 'rejected'
  if (roll < reject + edit) return 'edited'
  if (roll < reject + edit + auto) return 'auto_approved'
  return 'approved'
}

function openedAtFor(random: () => number, now: Date, index: number, count: number): Date {
  let daysAgo = 0.4 + (index / count) * HISTORY_DAYS + random() * 0.8
  const opened = new Date(now.getTime() - daysAgo * DAY)
  const weekday = opened.getUTCDay()
  if (weekday === 0 || weekday === 6) {
    daysAgo += (weekday === 0 ? 2 : 1) + Math.floor(random() * 4)
    opened.setTime(now.getTime() - daysAgo * DAY)
  }
  opened.setUTCHours(6 + Math.floor(random() * 10), Math.floor(random() * 60), 0, 0)
  if (opened.getTime() > now.getTime() - HOUR) opened.setTime(now.getTime() - 2 * HOUR)
  return opened
}

export function buildSimulatedLeadCases(params: { orgKey: string; count: number; now: Date }): SimulatedLeadCase[] {
  const cases: SimulatedLeadCase[] = []
  for (let index = 0; index < params.count; index += 1) {
    const key = `${LEAD_HISTORY_TRIGGER}:${params.orgKey}:${index}`
    const random = createRandom(key)
    const opened = openedAtFor(random, params.now, index, params.count)
    const daysAgo = (params.now.getTime() - opened.getTime()) / DAY
    const at = (hours: number) => new Date(opened.getTime() + hours * HOUR)

    const source = pick(random, [['website form', 0.42], ['trade fair', 0.18], ['partner referral', 0.2], ['LinkedIn', 0.2]] as const)
    const segment = pick(random, [['general contractor', 0.38], ['distributor', 0.27], ['installer', 0.25], ['retail chain', 0.1]] as const)
    const companySize = pick(random, [['1-49', 0.45], ['50-249', 0.38], ['250+', 0.17]] as const)
    const city = CITIES[Math.floor(random() * CITIES.length)]
    const companyName = `${NAME_STEMS[Math.floor(random() * NAME_STEMS.length)]} ${city} ${NAME_SUFFIXES[Math.floor(random() * NAME_SUFFIXES.length)]}`
    const sizeFactor = companySize === '250+' ? 4 : companySize === '50-249' ? 1.8 : 1
    const segmentFactor = segment === 'retail chain' ? 3 : segment === 'distributor' ? 1.6 : 1
    const dealValueEur = Math.min(250_000, Math.round((2_500 + Math.exp(random() * 2.4) * 1_800) * sizeFactor * segmentFactor))

    const researcherOnOpus = daysAgo > RESEARCHER_MODEL_SWITCH_DAYS_AGO
    const fixed = daysAgo < PLAYBOOK_FIX_DAYS_AGO
    const autoEligible = fixed && segment !== 'retail chain' && dealValueEur < 60_000
    const disposition = chooseDisposition(random, { fixed, autoEligible })
    const webTimeout = random() < 0.06
    const failed = webTimeout && random() < 0.35
    const open = !failed && daysAgo < 2.2 && random() < 0.7

    const runs: SimulatedLeadRun[] = []
    const addRun = (run: Omit<SimulatedLeadRun, 'costMicros'>) => {
      const costMicros = leadRunCostMicros(run.model, run.inputTokens, run.outputTokens)
      runs.push({ ...run, costMicros })
      return runs[runs.length - 1]
    }

    let cursor = 0.01
    const webAttempts = webTimeout ? 2 : 1
    for (let attempt = 0; attempt < webAttempts; attempt += 1) {
      const timedOut = webTimeout && (failed || attempt === 0)
      const inputTokens = Math.round(between(random, 16_000, 26_000) * (timedOut ? 0.6 : 1))
      addRun({
        id: deterministicUuid(`${key}:run:web:${attempt}`),
        parentRunId: null,
        agentId: LEAD_WEB_RESEARCHER_AGENT_ID,
        stepId: 'research',
        agentType: 'researcher',
        resultKind: 'research',
        model: 'gpt-6.1-terra',
        inputTokens,
        outputTokens: timedOut ? Math.round(between(random, 150, 400)) : Math.round(between(random, 1_200, 2_100)),
        latencyMs: timedOut ? 120_000 : Math.round(between(random, 28_000, 65_000)),
        confidence: null,
        status: timedOut ? 'error' : 'ok',
        errorMessage: timedOut ? 'web_fetch timed out after 120 s' : null,
        createdAt: at(cursor),
      })
      cursor += timedOut ? 0.04 : 0.02
    }

    let proposal: SimulatedLeadProposal | null = null
    let qualificationAt = cursor
    let proposalAt = cursor
    if (!failed) {
      const researcherModel: LeadModel = researcherOnOpus ? 'claude-opus-5' : 'claude-sonnet-5-5'
      const researcher = addRun({
        id: deterministicUuid(`${key}:run:company`),
        parentRunId: null,
        agentId: LEAD_COMPANY_RESEARCHER_AGENT_ID,
        stepId: 'qualify',
        agentType: 'researcher',
        resultKind: 'research',
        model: researcherModel,
        inputTokens: Math.round(between(random, 11_000, 15_500)),
        outputTokens: Math.round(between(random, 1_500, 2_300)),
        latencyMs: Math.round(between(random, researcherOnOpus ? 55_000 : 35_000, researcherOnOpus ? 95_000 : 60_000)),
        confidence: null,
        status: 'ok',
        errorMessage: null,
        createdAt: at(cursor),
      })
      addRun({
        id: deterministicUuid(`${key}:run:revenue`),
        parentRunId: researcher.id,
        agentId: LEAD_REVENUE_ESTIMATOR_AGENT_ID,
        stepId: 'qualify',
        agentType: 'researcher',
        resultKind: 'research',
        model: 'claude-haiku-5-5',
        inputTokens: Math.round(between(random, 4_000, 6_200)),
        outputTokens: Math.round(between(random, 500, 900)),
        latencyMs: Math.round(between(random, 4_000, 9_000)),
        confidence: null,
        status: 'ok',
        errorMessage: null,
        createdAt: at(cursor + 0.005),
      })
      qualificationAt = cursor + 0.03
      proposalAt = qualificationAt + 0.01
      const confidence = Math.round(between(random, fixed ? 0.84 : 0.72, 0.99) * 100) / 100
      const healthCheck = addRun({
        id: deterministicUuid(`${key}:run:health`),
        parentRunId: null,
        agentId: LEAD_HEALTH_CHECK_AGENT_ID,
        stepId: 'propose',
        agentType: 'decision_maker',
        resultKind: 'proposal',
        model: 'claude-sonnet-5-5',
        inputTokens: Math.round(between(random, 6_000, 9_000)),
        outputTokens: Math.round(between(random, 400, 800)),
        latencyMs: Math.round(between(random, 9_000, 18_000)),
        confidence,
        status: 'ok',
        errorMessage: null,
        createdAt: at(proposalAt),
      })
      const finalDisposition: LeadDisposition = open ? 'pending' : disposition === 'auto_approved' && confidence < 0.9 ? 'approved' : disposition
      const humanWait = between(random, 0.5, source === 'trade fair' ? 30 : 16) + (finalDisposition === 'edited' ? between(random, 1, 6) : 0)
      const decidedAt = open ? null : at(proposalAt + (finalDisposition === 'auto_approved' ? 0.01 : humanWait))
      const stage = segment === 'retail chain' || dealValueEur > 80_000 ? 'qualified_enterprise' : dealValueEur < 6_000 ? 'nurture' : 'qualified'
      const editReasons = fixed ? EDIT_REASONS_AFTER_FIX : EDIT_REASONS_BEFORE_FIX
      proposal = {
        id: deterministicUuid(`${key}:proposal`),
        runId: healthCheck.id,
        stage,
        disposition: finalDisposition,
        decidedBy: open ? null : finalDisposition === 'auto_approved' ? 'rule' : 'user',
        confidence,
        createdAt: healthCheck.createdAt,
        decidedAt,
        correction:
          finalDisposition === 'edited'
            ? { action: 'edit', reason: editReasons[Math.floor(random() * editReasons.length)] }
            : finalDisposition === 'rejected'
              ? { action: 'reject', reason: REJECT_REASONS[Math.floor(random() * REJECT_REASONS.length)] }
              : null,
      }
    }

    const status: SimulatedLeadCase['status'] = failed ? 'failed' : open ? 'waiting_on_you' : 'completed'
    const decisionAt = proposal?.decidedAt ? (proposal.decidedAt.getTime() - opened.getTime()) / HOUR : null
    const handoffAt = decisionAt === null ? null : decisionAt + between(random, 0.1, 1.5)
    const timeline: Array<[string, number]> = [['intake', 0.005], ['research', cursor - 0.01]]
    if (!failed) timeline.push(['qualification', qualificationAt], ['proposal', proposalAt])
    if (decisionAt !== null && handoffAt !== null) timeline.push(['decision', decisionAt], ['handoff', handoffAt])

    cases.push({
      processInstanceId: deterministicUuid(`${key}:process`),
      workflowInstanceId: deterministicUuid(`${key}:workflow`),
      idempotencyKey: key,
      companyName,
      valueMinor: dealValueEur * 100,
      facets: {
        source,
        segment,
        companySize,
        region: city,
        proposedStage: proposal?.stage ?? 'none',
        slaDueAt: new Date(opened.getTime() + SLA_HOURS * HOUR).toISOString(),
      },
      status,
      openedAt: opened,
      completedAt: status === 'completed' && handoffAt !== null ? at(handoffAt) : status === 'failed' ? at(cursor + 0.05) : null,
      milestones: timeline.map(([milestone, hours]) => ({ key: milestone, at: at(hours) })),
      currentStage: failed ? 'research' : open ? 'propose' : 'handoff',
      runs,
      proposal,
    })
  }
  return cases
}
