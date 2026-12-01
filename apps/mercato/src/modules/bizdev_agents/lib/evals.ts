import { randomUUID } from 'node:crypto'
import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import { AgentEvalAssertion, AgentEvalCase } from '@open-mercato/enterprise/modules/agent_orchestrator/data/entities'
import { canonicalInputKey } from '@open-mercato/enterprise/modules/agent_orchestrator/lib/eval/canonicalInputKey'
import { COMPANY_RESEARCHER_AGENT_ID, COMPANY_SCOUT_AGENT_ID, MESSAGE_DRAFTER_AGENT_ID } from '../data/constants'
import { scriptedDraftOutput, scriptedResearchOutput } from './testDoubles'
import type { BizdevScope } from './peers'

export type EvalAssertionSeed = {
  key: string
  scorerKey: string
  title: string
  description: string
  appliesTo: string
  type: 'deterministic' | 'llm_judge'
  severity: 'gate' | 'warn'
  config: Record<string, unknown>
}

export type EvalCaseSeed = {
  name: string
  agentDefinitionId: string
  processType: string
  input: Record<string, unknown>
  expected: Record<string, unknown> | null
}

const HOOK = {
  id: '00000000-0000-4000-8000-0000000000a1',
  title: 'Dispatch automation',
  caseSummary: 'A mid-market carrier automated dispatch planning.',
  publishedCaseUrl: 'https://example.com/cases/dispatch-automation',
  template: null,
  figures: ['Dispatch planning time: -32%'],
}

const FACT = { id: '00000000-0000-4000-8000-0000000000b1', key: 'trigger:new_coo', value: 'Anna Example joined as COO', observedAt: '2026-10-20' }

function drafterInput(channel: 'linkedin_connection_note' | 'linkedin_dm', limit: number) {
  return {
    prospectId: '00000000-0000-4000-8000-0000000000c1',
    person: { name: 'Anna Example', seat: 'COO' },
    company: { name: 'Example Logistics GmbH' },
    warmthLevel: 'connected',
    nextAction: channel === 'linkedin_connection_note' ? 'connect' : 'dm',
    channel,
    limits: { body: limit, subject: null },
    hook: HOOK,
    matchReason: 'company.industry in ["logistics"] ✓ · trigger:new_coo age ≤ 120 days ✓',
    facts: [FACT],
    repair: null,
  }
}

const RESEARCH_INPUT = {
  company: {
    id: '00000000-0000-4000-8000-0000000000d1',
    name: 'Example Logistics GmbH',
    domain: 'example.com',
    websiteUrl: 'https://example.com',
    industry: 'logistics',
    country: 'DE',
    headcount: 640,
    knownFacts: [],
  },
  strategy: {
    targetSeats: ['COO', 'Head of Operations', 'CTO'],
    triggers: [{ key: 'trigger:new_coo', label: 'New COO hired', maxAgeDays: 120 }],
    industries: ['logistics'],
    sizeMin: 200,
    sizeMax: 2000,
    geographies: ['DE'],
  },
  factKeys: ['industry', 'headcount', 'hq_country', 'trigger:new_coo'],
}

export const EVAL_ASSERTION_SEEDS: EvalAssertionSeed[] = [
  {
    key: 'bizdev_drafter_connection_note_limit',
    scorerKey: 'regex',
    title: 'Connection note stays under 300 characters',
    description: 'The body of a connection note has at most 299 characters.',
    appliesTo: MESSAGE_DRAFTER_AGENT_ID,
    type: 'deterministic',
    severity: 'gate',
    config: { path: 'data.body', pattern: '^[\\s\\S]{1,299}$' },
  },
  {
    key: 'bizdev_drafter_labelled_numbers',
    scorerKey: 'regex',
    title: 'Every number is a published hook figure',
    description: 'The body contains no number other than the hook figure -32 (labelled-numbers rule).',
    appliesTo: MESSAGE_DRAFTER_AGENT_ID,
    type: 'deterministic',
    severity: 'gate',
    config: { path: 'data.body', pattern: '^(?:[^0-9]|-?32%?)*$' },
  },
  {
    key: 'bizdev_drafter_facts_from_input',
    scorerKey: 'json_path_compare',
    title: 'Only facts from the input are used',
    description: 'factsUsed contains the confirmed fact id given in the input.',
    appliesTo: MESSAGE_DRAFTER_AGENT_ID,
    type: 'deterministic',
    severity: 'gate',
    config: { path: 'data.factsUsed', operator: 'contains', value: FACT.id },
  },
  {
    key: 'bizdev_drafter_tone',
    scorerKey: 'llm_judge',
    title: 'Tone: plain, friendly, no pressure',
    description: 'LLM judge: the message is plain English, friendly, specific and without fake urgency.',
    appliesTo: MESSAGE_DRAFTER_AGENT_ID,
    type: 'llm_judge',
    severity: 'warn',
    config: {
      rubric:
        'Pass when the message is one short, plain-English, friendly note that references the given fact and hook, with no hype, no pressure, no fake urgency and no placeholder left.',
    },
  },
  {
    key: 'bizdev_researcher_fact_has_source',
    scorerKey: 'regex',
    title: 'Every fact has a source URL',
    description: 'The first fact carries an http(s) sourceUrl.',
    appliesTo: COMPANY_RESEARCHER_AGENT_ID,
    type: 'deterministic',
    severity: 'gate',
    config: { path: 'data.facts[0].sourceUrl', pattern: '^https?://' },
  },
  {
    key: 'bizdev_researcher_observed_date',
    scorerKey: 'regex',
    title: 'observedAt is a date',
    description: 'The first fact carries an observedAt date (YYYY-MM-DD); the module drops future dates before recording.',
    appliesTo: COMPANY_RESEARCHER_AGENT_ID,
    type: 'deterministic',
    severity: 'gate',
    config: { path: 'data.facts[0].observedAt', pattern: '^\\d{4}-\\d{2}-\\d{2}' },
  },
  {
    key: 'bizdev_researcher_aggregator_confidence',
    scorerKey: 'json_path_compare',
    title: 'Aggregator-only facts stay Likely',
    description: 'A fact sourced only from an aggregator (Crunchbase in the golden case) has confidence ≤ 0.69.',
    appliesTo: COMPANY_RESEARCHER_AGENT_ID,
    type: 'deterministic',
    severity: 'warn',
    config: { path: 'data.facts[1].confidence', operator: 'lte', value: '0.69' },
  },
  {
    key: 'bizdev_researcher_max_seats',
    scorerKey: 'json_path_compare',
    title: 'At most 3 seats',
    description: 'The researcher returns at most three ranked seats.',
    appliesTo: COMPANY_RESEARCHER_AGENT_ID,
    type: 'deterministic',
    severity: 'gate',
    config: { path: 'data.seats.length', operator: 'lte', value: '3' },
  },
  {
    key: 'bizdev_researcher_no_linkedin',
    scorerKey: 'regex',
    title: 'No LinkedIn sources',
    description: 'No fact cites linkedin.com.',
    appliesTo: COMPANY_RESEARCHER_AGENT_ID,
    type: 'deterministic',
    severity: 'gate',
    config: { path: 'data.facts', pattern: 'linkedin\\.com', negate: true },
  },
  {
    key: 'bizdev_scout_max_companies',
    scorerKey: 'json_path_compare',
    title: 'At most 10 companies',
    description: 'The scout returns at most ten companies per run.',
    appliesTo: COMPANY_SCOUT_AGENT_ID,
    type: 'deterministic',
    severity: 'gate',
    config: { path: 'data.companies.length', operator: 'lte', value: '10' },
  },
]

export function buildEvalCaseSeeds(now: Date = new Date()): EvalCaseSeed[] {
  const note = drafterInput('linkedin_connection_note', 299)
  const dm = drafterInput('linkedin_dm', 1000)
  return [
    {
      name: 'Drafter — connection note under 300 characters with the hook figure',
      agentDefinitionId: MESSAGE_DRAFTER_AGENT_ID,
      processType: 'bizdev.draft',
      input: note,
      expected: scriptedDraftOutput(note),
    },
    {
      name: 'Drafter — DM uses only the given fact and figure',
      agentDefinitionId: MESSAGE_DRAFTER_AGENT_ID,
      processType: 'bizdev.draft',
      input: dm,
      expected: scriptedDraftOutput(dm),
    },
    {
      name: 'Drafter — repair removes an unlabelled number',
      agentDefinitionId: MESSAGE_DRAFTER_AGENT_ID,
      processType: 'bizdev.draft',
      input: {
        ...note,
        repair: {
          previousSubject: null,
          previousBody: 'Hi Anna, a similar team cut planning time by 45%. Open to compare notes?',
          error: '"45%" is not a published figure of this hook. Use only these figures: -32%. Remove every other number.',
        },
      },
      expected: null,
    },
    {
      name: 'Researcher — sourced, dated facts and ranked seats (golden run fixture)',
      agentDefinitionId: COMPANY_RESEARCHER_AGENT_ID,
      processType: 'bizdev.research',
      input: RESEARCH_INPUT,
      expected: scriptedResearchOutput(RESEARCH_INPUT, now),
    },
  ]
}

export type SeedEvalsResult = { assertionsCreated: number; casesCreated: number; skipped: number }

export async function seedBizdevEvals(em: EntityManager, scope: BizdevScope, now: Date = new Date()): Promise<SeedEvalsResult> {
  const result: SeedEvalsResult = { assertionsCreated: 0, casesCreated: 0, skipped: 0 }
  for (const seed of EVAL_ASSERTION_SEEDS) {
    const existing = await em.findOne(AgentEvalAssertion, {
      organizationId: scope.organizationId,
      appliesTo: seed.appliesTo,
      key: seed.key,
      deletedAt: null,
    } as FilterQuery<AgentEvalAssertion>)
    if (existing) {
      result.skipped += 1
      continue
    }
    em.persist(
      em.create(AgentEvalAssertion, {
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
        key: seed.key,
        scorerKey: seed.scorerKey,
        title: seed.title,
        description: seed.description,
        appliesTo: seed.appliesTo,
        type: seed.type,
        severity: seed.severity,
        config: seed.config,
      }),
    )
    result.assertionsCreated += 1
  }
  for (const seed of buildEvalCaseSeeds(now)) {
    const existing = await em.findOne(AgentEvalCase, {
      organizationId: scope.organizationId,
      agentDefinitionId: seed.agentDefinitionId,
      name: seed.name,
      deletedAt: null,
    } as FilterQuery<AgentEvalCase>)
    if (existing) {
      result.skipped += 1
      continue
    }
    em.persist(
      em.create(AgentEvalCase, {
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
        sourceType: 'golden_run',
        sourceId: randomUUID(),
        agentDefinitionId: seed.agentDefinitionId,
        name: seed.name,
        processType: seed.processType,
        input: seed.input,
        inputKey: canonicalInputKey(seed.input),
        expected: seed.expected,
        status: 'draft',
      }),
    )
    result.casesCreated += 1
  }
  await em.flush()
  return result
}
