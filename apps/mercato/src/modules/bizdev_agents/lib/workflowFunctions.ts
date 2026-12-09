import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import type { z } from 'zod'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { isCrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { AgentRun } from '@open-mercato/enterprise/modules/agent_orchestrator/data/entities'
import type { DraftChannel } from '../../outreach/data/constants'
import {
  COMPANY_RESEARCHER_AGENT_ID,
  COMPANY_SCOUT_AGENT_ID,
  MESSAGE_DRAFTER_AGENT_ID,
  type PipelineSubjectKind,
  type ProcessKey,
} from '../data/constants'
import {
  draftFinalizeArgsSchema,
  draftPrepareArgsSchema,
  recordFailureArgsSchema,
  researchPersistArgsSchema,
  researchPrepareArgsSchema,
  scoutPersistArgsSchema,
  scoutPrepareArgsSchema,
} from '../data/validators'
import type { CommandBus } from '@open-mercato/shared/lib/commands'
import { createAgentCommandDeps, executeAsAgent, type AgentCommandDeps } from './agentCommands'
import { systemContext } from './processStarter'
import { buildResearchInput, buildScoutInput, loadScoutExclusions, loadStrategyBrief } from './context'
import { buildDrafterInput, buildRepairInput, parseDraftResult, resolveDraftChannel, validateDraft, type DrafterInput } from './drafting'
import { notifyDraftReady } from './notify'
import { recordPipelineUpdate, summarizeMatchReason, type PipelineSubject } from './projection'
import { decideDraftOutcome, draftFailedMessage } from './repairLoop'
import { parseResearchResult, sanitizeResearch } from './research'
import { parseScoutResult, sanitizeScoutCompanies } from './scout'
import { resolvePeers, type BizdevPeers, type BizdevScope, type Resolver } from './peers'

const logger = createLogger('bizdev_agents').child({ component: 'workflowFunctions' })

export type BizdevFunctionContext = {
  workflowInstance: {
    id: string
    tenantId: string
    organizationId: string
    metadata?: { initiatedBy?: string | null } | null
  }
}

export type BizdevWorkflowFunction<TResult> = (args: unknown, context: BizdevFunctionContext) => Promise<TResult>

export type WorkflowFunctionDeps = {
  container: Resolver
  em: () => EntityManager
  peers: () => BizdevPeers
  commands: () => AgentCommandDeps
  now: () => Date
}

export function createWorkflowFunctionDeps(container: Resolver): WorkflowFunctionDeps {
  return {
    container,
    em: () => container.resolve<EntityManager>('em').fork(),
    peers: () => resolvePeers(container),
    commands: () => createAgentCommandDeps(container),
    now: () => new Date(),
  }
}

function scopeOf(context: BizdevFunctionContext): BizdevScope {
  const instance = context?.workflowInstance
  if (!instance?.tenantId || !instance.organizationId) {
    throw new Error('[internal] bizdev_agents workflow functions need a tenant- and organization-scoped workflow instance')
  }
  return { tenantId: instance.tenantId, organizationId: instance.organizationId }
}

function initiatorOf(context: BizdevFunctionContext): string | null {
  const initiatedBy = context.workflowInstance.metadata?.initiatedBy
  return typeof initiatedBy === 'string' && initiatedBy.length > 0 ? initiatedBy : null
}

function parseArgs<T extends z.ZodTypeAny>(schema: T, args: unknown, name: string): z.infer<T> {
  const parsed = schema.safeParse(args ?? {})
  if (!parsed.success) {
    throw new Error(`[internal] ${name}: invalid arguments — ${parsed.error.issues[0]?.message ?? 'invalid'}`)
  }
  return parsed.data
}

function errorText(err: unknown): string {
  if (isCrudHttpError(err)) {
    const body = err.body ?? {}
    const code = typeof body.code === 'string' ? body.code : null
    const error = typeof body.error === 'string' ? body.error : null
    return [code, error].filter(Boolean).join(': ') || `HTTP ${err.status}`
  }
  return err instanceof Error ? err.message : String(err)
}

export async function findAgentRun(
  em: EntityManager,
  scope: BizdevScope,
  workflowInstanceId: string,
  stepIds: readonly string[],
): Promise<{ id: string; errorMessage: string | null } | null> {
  const run = await em.findOne(
    AgentRun,
    {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      workflowInstanceId,
      stepId: { $in: [...stepIds] },
    } as FilterQuery<AgentRun>,
    { orderBy: { createdAt: 'desc' } },
  )
  return run ? { id: run.id, errorMessage: run.errorMessage ?? null } : null
}

const PROCESS_SUBJECT: Record<ProcessKey, PipelineSubjectKind> = { scout: 'strategy', research: 'company', draft: 'prospect' }

const RESEARCH_STATUS_BY_PIPELINE_STATUS: Partial<Record<string, 'researching' | 'researched' | 'failed'>> = {
  running: 'researching',
  done: 'researched',
  failed: 'failed',
}

async function syncCompanyResearchStatus(deps: WorkflowFunctionDeps, scope: BizdevScope, companyId: string, pipelineStatus: string): Promise<void> {
  const status = RESEARCH_STATUS_BY_PIPELINE_STATUS[pipelineStatus]
  if (!status) return
  try {
    const commandBus = deps.container.resolve<CommandBus>('commandBus')
    await commandBus.execute('prospects.company.research_status.set', {
      input: { tenantId: scope.tenantId, organizationId: scope.organizationId, customerCompanyId: companyId, status },
      ctx: systemContext(deps.container, scope),
    })
  } catch (err) {
    logger.warn('Could not sync the company research status', { companyId, status, error: errorText(err) })
  }
}

async function recordFor(
  deps: WorkflowFunctionDeps,
  scope: BizdevScope,
  subject: PipelineSubject,
  update: Parameters<typeof recordPipelineUpdate>[3],
): Promise<void> {
  await recordPipelineUpdate(deps.em(), scope, subject, update, deps.now())
  if (subject.kind === 'company' && update.process === 'research') {
    await syncCompanyResearchStatus(deps, scope, subject.id, update.status)
  }
}

export function createScoutPrepareFunction(deps: WorkflowFunctionDeps): BizdevWorkflowFunction<{ agentInput: unknown; strategyName: string }> {
  return async (rawArgs, context) => {
    const args = parseArgs(scoutPrepareArgsSchema, rawArgs, 'bizdev_agents.scout_prepare')
    const scope = scopeOf(context)
    const subject: PipelineSubject = { kind: 'strategy', id: args.strategyId }
    const brief = await loadStrategyBrief(deps.peers(), scope, args.strategyId)
    if (!brief) {
      await recordFor(deps, scope, subject, {
        process: 'scout',
        step: 'scouting',
        status: 'failed',
        errorMessage: 'The strategy has no published version.',
        strategyId: args.strategyId,
      })
      throw new Error('[internal] bizdev_agents.scout_prepare: the strategy has no published version')
    }
    const exclusions = await loadScoutExclusions(deps.em(), scope, args.strategyId)
    await recordFor(deps, scope, subject, {
      process: 'scout',
      step: 'scouting',
      status: 'running',
      strategyId: args.strategyId,
      workflowInstanceId: context.workflowInstance.id,
      agentId: COMPANY_SCOUT_AGENT_ID,
      onBehalfOfUserId: initiatorOf(context),
    })
    return { agentInput: buildScoutInput(brief, exclusions), strategyName: brief.name }
  }
}

export type ScoutPersistSummary = { found: number; added: number; alreadyKnown: number; dropped: number; failed: number }

export function createScoutPersistFunction(deps: WorkflowFunctionDeps): BizdevWorkflowFunction<ScoutPersistSummary> {
  return async (rawArgs, context) => {
    const args = parseArgs(scoutPersistArgsSchema, rawArgs, 'bizdev_agents.scout_persist')
    const scope = scopeOf(context)
    const em = deps.em()
    const companies = parseScoutResult(args.result)
    const exclusions = await loadScoutExclusions(em, scope, args.strategyId)
    const { candidates, dropped } = sanitizeScoutCompanies(companies, exclusions)
    const run = await findAgentRun(em, scope, context.workflowInstance.id, ['scouting'])
    const onBehalfOfUserId = initiatorOf(context)
    const commandDeps = deps.commands()
    const summary: ScoutPersistSummary = { found: companies.length, added: 0, alreadyKnown: 0, dropped: dropped.length, failed: 0 }
    for (const candidate of candidates) {
      try {
        const result = await executeAsAgent<{ created: boolean }>(deps.container, commandDeps, {
          scope,
          agentId: COMPANY_SCOUT_AGENT_ID,
          onBehalfOfUserId,
          commandId: 'prospects.company.add',
          input: {
            strategyId: args.strategyId,
            company: {
              name: candidate.name,
              domain: candidate.domain,
              websiteUrl: candidate.websiteUrl,
              industry: candidate.industry,
              country: candidate.country,
              headcount: candidate.headcount,
            },
            source: 'agent',
            discoveryReason: candidate.whyItFits,
            agentRunId: run?.id ?? null,
            sourceUrl: candidate.sourceUrl,
          },
        })
        if (result?.created) summary.added += 1
        else summary.alreadyKnown += 1
      } catch (err) {
        summary.failed += 1
        logger.warn('The scout could not add a company', { strategyId: args.strategyId, company: candidate.name, error: errorText(err) })
      }
    }
    await recordFor(deps, scope, { kind: 'strategy', id: args.strategyId }, {
      process: 'scout',
      step: 'scouted',
      status: 'done',
      agentRunId: run?.id ?? null,
      details: { ...summary },
    })
    return summary
  }
}

export function createResearchPrepareFunction(deps: WorkflowFunctionDeps): BizdevWorkflowFunction<{ agentInput: unknown; companyName: string }> {
  return async (rawArgs, context) => {
    const args = parseArgs(researchPrepareArgsSchema, rawArgs, 'bizdev_agents.research_prepare')
    const scope = scopeOf(context)
    const subject: PipelineSubject = { kind: 'company', id: args.companyId }
    const brief = await loadStrategyBrief(deps.peers(), scope, args.strategyId)
    const input = brief ? await buildResearchInput(deps.em(), scope, args.companyId, brief) : null
    if (!brief || !input) {
      await recordFor(deps, scope, subject, {
        process: 'research',
        step: 'researching',
        status: 'failed',
        errorMessage: brief ? 'The company was not found in the CRM.' : 'The strategy has no published version.',
        customerCompanyId: args.companyId,
        strategyId: args.strategyId,
      })
      throw new Error('[internal] bizdev_agents.research_prepare: missing company or strategy version')
    }
    await recordFor(deps, scope, subject, {
      process: 'research',
      step: 'researching',
      status: 'running',
      customerCompanyId: args.companyId,
      strategyId: args.strategyId,
      workflowInstanceId: context.workflowInstance.id,
      agentId: COMPANY_RESEARCHER_AGENT_ID,
      onBehalfOfUserId: initiatorOf(context),
    })
    return { agentInput: input, companyName: input.company.name ?? args.companyId }
  }
}

export type ResearchPersistSummary = { facts: number; confirmed: number; likely: number; seats: number; dropped: number; failed: number }

export function createResearchPersistFunction(deps: WorkflowFunctionDeps): BizdevWorkflowFunction<ResearchPersistSummary> {
  return async (rawArgs, context) => {
    const args = parseArgs(researchPersistArgsSchema, rawArgs, 'bizdev_agents.research_persist')
    const scope = scopeOf(context)
    const em = deps.em()
    const brief = await loadStrategyBrief(deps.peers(), scope, args.strategyId)
    const cleaned = sanitizeResearch(parseResearchResult(args.result), {
      today: deps.now(),
      triggerKeys: brief?.triggers.map((trigger) => trigger.key) ?? [],
    })
    const run = await findAgentRun(em, scope, context.workflowInstance.id, ['researching'])
    const onBehalfOfUserId = initiatorOf(context)
    const commandDeps = deps.commands()
    const summary: ResearchPersistSummary = { facts: 0, confirmed: 0, likely: 0, seats: 0, dropped: cleaned.dropped.length, failed: 0 }
    for (const fact of cleaned.facts) {
      try {
        const result = await executeAsAgent<{ status?: string; unchanged?: boolean }>(deps.container, commandDeps, {
          scope,
          agentId: COMPANY_RESEARCHER_AGENT_ID,
          onBehalfOfUserId,
          commandId: 'prospects.fact.record',
          input: {
            customerCompanyId: args.companyId,
            strategyId: args.strategyId,
            key: fact.key,
            value: fact.value,
            sourceUrl: fact.sourceUrl,
            observedAt: fact.observedAt,
            confidence: fact.confidence,
            origin: 'agent',
            agentRunId: run?.id ?? null,
            skipIfSameValue: true,
          },
        })
        summary.facts += 1
        if (result?.status === 'confirmed') summary.confirmed += 1
        if (result?.status === 'likely') summary.likely += 1
      } catch (err) {
        summary.failed += 1
        logger.warn('The researcher could not record a fact', { companyId: args.companyId, key: fact.key, error: errorText(err) })
      }
    }
    for (const seat of cleaned.seats) {
      try {
        await executeAsAgent(deps.container, commandDeps, {
          scope,
          agentId: COMPANY_RESEARCHER_AGENT_ID,
          onBehalfOfUserId,
          commandId: 'prospects.seat.set',
          input: {
            customerCompanyId: args.companyId,
            strategyId: args.strategyId,
            rank: seat.rank,
            seatTitle: seat.title,
            rationale: seat.rationale,
            sourceUrl: seat.sourceUrl,
            person: { firstName: seat.firstName, lastName: seat.lastName, jobTitle: seat.title, profileUrl: seat.profileUrl },
            origin: 'agent',
            agentRunId: run?.id ?? null,
          },
        })
        summary.seats += 1
      } catch (err) {
        summary.failed += 1
        logger.warn('The researcher could not set a seat', { companyId: args.companyId, rank: seat.rank, error: errorText(err) })
      }
    }
    await recordFor(deps, scope, { kind: 'company', id: args.companyId }, {
      process: 'research',
      step: 'researched',
      status: 'done',
      agentRunId: run?.id ?? null,
      details: { ...summary },
    })
    return summary
  }
}

export type DraftPrepared =
  | { shouldDraft: false; reason: string; subjectLabel: string }
  | {
      shouldDraft: true
      subjectLabel: string
      agentInput: DrafterInput
      hookId: string
      channel: DraftChannel
      confirmedFactIds: string[]
      band: string | null
      nextAction: string
      recipients: string[]
      personName: string | null
      hookTitle: string
    }

export function createDraftPrepareFunction(deps: WorkflowFunctionDeps): BizdevWorkflowFunction<DraftPrepared> {
  return async (rawArgs, context) => {
    const args = parseArgs(draftPrepareArgsSchema, rawArgs, 'bizdev_agents.draft_prepare')
    const scope = scopeOf(context)
    const peers = deps.peers()
    const subject: PipelineSubject = { kind: 'prospect', id: args.prospectId }
    const prospect = await peers.prospects.getProspect(args.prospectId, scope)
    if (!prospect) throw new Error('[internal] bizdev_agents.draft_prepare: prospect not found')
    const subjectLabel = [prospect.personName, prospect.companyName].filter(Boolean).join(' — ') || args.prospectId
    const links = {
      prospectId: prospect.id,
      customerPersonId: prospect.customerPersonId,
      customerCompanyId: prospect.customerCompanyId,
      strategyId: prospect.strategyId,
      workflowInstanceId: context.workflowInstance.id,
      agentId: MESSAGE_DRAFTER_AGENT_ID,
      onBehalfOfUserId: initiatorOf(context),
    }
    const scoreKey = { lastDraftBand: prospect.band ?? null, lastDraftNextAction: prospect.nextAction ?? null }
    const channel = resolveDraftChannel(prospect.nextAction)
    if (!channel || !prospect.nextAction) {
      await recordFor(deps, scope, subject, { process: 'draft', step: 'no_channel', status: 'skipped', ...links, ...scoreKey })
      return { shouldDraft: false, reason: 'no_channel', subjectLabel }
    }
    await recordFor(deps, scope, subject, { process: 'draft', step: 'matching', status: 'running', ...links })
    const matchContext = await peers.prospects.getMatchContext(args.prospectId, scope)
    if (!matchContext) throw new Error('[internal] bizdev_agents.draft_prepare: match context unavailable')
    const match = await peers.matcher.match({
      scope,
      strategyId: matchContext.strategyId ?? null,
      context: { ...matchContext.context, channel } as Parameters<BizdevPeers['matcher']['match']>[0]['context'],
      now: deps.now(),
    })
    const matchReason = summarizeMatchReason(match)
    if (!match.hook) {
      await recordFor(deps, scope, subject, { process: 'draft', step: 'no_hook', status: 'no_hook', matchReason, ...links, ...scoreKey })
      return { shouldDraft: false, reason: 'no_hook', subjectLabel }
    }
    const [hook, facts] = await Promise.all([
      peers.playbooks.getHook(scope, match.hook.id),
      peers.prospects.listConfirmedFacts(prospect.customerCompanyId, scope),
    ])
    if (!hook) throw new Error('[internal] bizdev_agents.draft_prepare: matched hook not found')
    const confirmed = facts.filter((fact) => fact.status === 'confirmed').slice(0, 20)
    if (confirmed.length === 0) {
      await recordFor(deps, scope, subject, {
        process: 'draft',
        step: 'no_confirmed_facts',
        status: 'skipped',
        matchReason,
        ...links,
        ...scoreKey,
      })
      return { shouldDraft: false, reason: 'no_confirmed_facts', subjectLabel }
    }
    const agentInput = buildDrafterInput({
      prospectId: prospect.id,
      personName: prospect.personName,
      seatTitle: matchContext.context.person?.seat ?? null,
      companyName: prospect.companyName,
      warmthLevel: prospect.warmthLevel,
      nextAction: prospect.nextAction,
      channel,
      hook: {
        id: hook.id,
        title: hook.title,
        caseSummary: hook.caseSummary,
        publishedCaseUrl: hook.publishedCaseUrl,
        messageTemplate: hook.messageTemplate,
        figures: hook.publishedFigures,
      },
      matchReason: matchReason.summary,
      facts: confirmed.map((fact) => ({ id: fact.id, key: fact.key, value: fact.value, observedAt: fact.observedAt, sourceUrl: fact.sourceUrl })),
    })
    await recordFor(deps, scope, subject, { process: 'draft', step: 'drafting', status: 'running', matchReason, ...links })
    return {
      shouldDraft: true,
      subjectLabel,
      agentInput,
      hookId: hook.id,
      channel,
      confirmedFactIds: confirmed.map((fact) => fact.id),
      band: prospect.band ?? null,
      nextAction: prospect.nextAction,
      recipients: [prospect.ownerUserId, prospect.operatorUserId].filter((value): value is string => !!value),
      personName: prospect.personName,
      hookTitle: hook.title,
    }
  }
}

export type DraftFinalizeResult = { needsRepair: boolean; draftId: string | null; repairInput: DrafterInput | null; failure: string | null }

function readPrepared(raw: unknown): Extract<DraftPrepared, { shouldDraft: true }> | null {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  if (record.shouldDraft !== true || typeof record.hookId !== 'string' || typeof record.channel !== 'string') return null
  if (!record.agentInput || typeof record.agentInput !== 'object') return null
  return raw as Extract<DraftPrepared, { shouldDraft: true }>
}

export function createDraftFinalizeFunction(deps: WorkflowFunctionDeps): BizdevWorkflowFunction<DraftFinalizeResult> {
  return async (rawArgs, context) => {
    const args = parseArgs(draftFinalizeArgsSchema, rawArgs, 'bizdev_agents.draft_finalize')
    const scope = scopeOf(context)
    const subject: PipelineSubject = { kind: 'prospect', id: args.prospectId }
    const prepared = readPrepared(args.prepared)
    if (!prepared) throw new Error('[internal] bizdev_agents.draft_finalize: the prepared drafting context is missing')
    const peers = deps.peers()
    const em = deps.em()
    const scoreKey = { lastDraftBand: prepared.band, lastDraftNextAction: prepared.nextAction }
    const hook = await peers.playbooks.getHook(scope, prepared.hookId)
    const validation = validateDraft({
      result: args.result,
      channel: prepared.channel,
      figures: hook?.publishedFigures ?? [],
      confirmedFactIds: prepared.confirmedFactIds,
    })
    const outcome = decideDraftOutcome(args.attempt, validation)
    const run = await findAgentRun(em, scope, context.workflowInstance.id, args.attempt === 1 ? ['drafting'] : ['repairing'])
    if (outcome.action === 'repair') {
      const previous = parseDraftResult(args.result)
      await recordFor(deps, scope, subject, { process: 'draft', step: 'repairing', status: 'running', agentRunId: run?.id ?? null })
      return {
        needsRepair: true,
        draftId: null,
        repairInput: buildRepairInput(prepared.agentInput, { subject: previous?.subject ?? null, body: previous?.body ?? '' }, outcome.message),
        failure: null,
      }
    }
    if (outcome.action === 'fail') {
      await recordFor(deps, scope, subject, {
        process: 'draft',
        step: 'draft_failed',
        status: 'draft_failed',
        errorMessage: draftFailedMessage(outcome.message),
        agentRunId: run?.id ?? null,
        ...scoreKey,
      })
      return { needsRepair: false, draftId: null, repairInput: null, failure: outcome.message }
    }
    try {
      const created = await executeAsAgent<{ id: string }>(deps.container, deps.commands(), {
        scope,
        agentId: MESSAGE_DRAFTER_AGENT_ID,
        onBehalfOfUserId: initiatorOf(context),
        commandId: 'outreach.draft.create',
        input: {
          prospectId: args.prospectId,
          channel: prepared.channel,
          hookId: prepared.hookId,
          subject: outcome.draft.subject,
          body: outcome.draft.body,
          factsUsed: outcome.draft.factsUsed,
          origin: 'agent',
          agentRunId: run?.id ?? null,
        },
      })
      await recordFor(deps, scope, subject, {
        process: 'draft',
        step: 'draft_ready',
        status: 'done',
        agentRunId: run?.id ?? null,
        details: { draftId: created.id, attempts: args.attempt, channel: prepared.channel },
        ...scoreKey,
      })
      await notifyDraftReady(deps.container, scope, {
        prospectId: args.prospectId,
        draftId: created.id,
        recipients: prepared.recipients,
        personName: prepared.personName,
        hookTitle: prepared.hookTitle,
      })
      return { needsRepair: false, draftId: created.id, repairInput: null, failure: null }
    } catch (err) {
      const message = errorText(err)
      if (isCrudHttpError(err) && err.body?.code === 'active_draft_exists') {
        await recordFor(deps, scope, subject, { process: 'draft', step: 'draft_exists', status: 'skipped', agentRunId: run?.id ?? null, ...scoreKey })
        return { needsRepair: false, draftId: null, repairInput: null, failure: null }
      }
      await recordFor(deps, scope, subject, {
        process: 'draft',
        step: 'draft_failed',
        status: 'draft_failed',
        errorMessage: draftFailedMessage(message),
        agentRunId: run?.id ?? null,
        ...scoreKey,
      })
      return { needsRepair: false, draftId: null, repairInput: null, failure: message }
    }
  }
}

export function createRecordFailureFunction(deps: WorkflowFunctionDeps): BizdevWorkflowFunction<{ recorded: boolean }> {
  return async (rawArgs, context) => {
    const args = parseArgs(recordFailureArgsSchema, rawArgs, 'bizdev_agents.record_failure')
    const scope = scopeOf(context)
    const run = await findAgentRun(deps.em(), scope, context.workflowInstance.id, [args.step ?? '', 'scouting', 'researching', 'drafting', 'repairing'])
    const message = run?.errorMessage ?? 'The agent run failed.'
    await recordFor(deps, scope, { kind: PROCESS_SUBJECT[args.process], id: args.subjectId }, {
      process: args.process,
      step: args.step ?? 'failed',
      status: args.process === 'draft' ? 'draft_failed' : 'failed',
      errorMessage: args.process === 'draft' ? draftFailedMessage(message) : message,
      agentRunId: run?.id ?? null,
    })
    return { recorded: true }
  }
}

export const BIZDEV_WORKFLOW_FUNCTIONS = [
  { name: 'bizdev_agents.scout_prepare', factory: createScoutPrepareFunction },
  { name: 'bizdev_agents.scout_persist', factory: createScoutPersistFunction },
  { name: 'bizdev_agents.research_prepare', factory: createResearchPrepareFunction },
  { name: 'bizdev_agents.research_persist', factory: createResearchPersistFunction },
  { name: 'bizdev_agents.draft_prepare', factory: createDraftPrepareFunction },
  { name: 'bizdev_agents.draft_finalize', factory: createDraftFinalizeFunction },
  { name: 'bizdev_agents.record_failure', factory: createRecordFailureFunction },
] as const
