import type { AwilixContainer } from 'awilix'
import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import { createLogger } from '@open-mercato/shared/lib/logger'
import type { WorkflowDefinitionAuthoring } from '@open-mercato/core/modules/workflows/lib/owned-definition'
import {
  readEnabledWorkflowCommandIds,
  writeEnabledWorkflowCommandIds,
  type WorkflowCommandConfigService,
} from '@open-mercato/core/modules/workflows/lib/workflow-command-settings'
import { listWorkflowSafeCommands } from '@open-mercato/core/modules/workflows/lib/workflow-safe-commands'
import { ProcessDefinition } from '@open-mercato/enterprise/modules/agent_orchestrator/data/entities'
import type { ProcessTrigger } from '@open-mercato/enterprise/modules/agent_orchestrator/data/validators'
import {
  BIZDEV_AGENTS_FEATURES,
  BIZDEV_AGENTS_MODULE_ID,
  LINKEDIN_DENY_DOMAINS,
  PROCESS_KEYS,
  PROCESS_NAMES,
  PROCESS_WORKFLOW_IDS,
  WORKFLOW_COMMAND_IDS,
  type ProcessKey,
} from '../data/constants'
import { scoutWorkflow } from '../process-workflows/scout'
import { researchWorkflow } from '../process-workflows/research'
import { draftWorkflow } from '../process-workflows/draft'
import type { BizdevWorkflowSeed } from '../process-workflows/shared'
import { provisionBizdevAgentPrincipals } from './principals'
import { tryResolve, type BizdevScope, type Resolver } from './peers'

const logger = createLogger('bizdev_agents').child({ component: 'processSeed' })

export const WORKFLOW_SEEDS: Record<ProcessKey, BizdevWorkflowSeed> = {
  scout: scoutWorkflow,
  research: researchWorkflow,
  draft: draftWorkflow,
}

const PROCESS_DESCRIPTIONS: Record<ProcessKey, string> = {
  scout: 'Find companies for a strategy on the live web (company scout) and add them as source agent.',
  research: 'Research a company on the live web (company researcher): facts with sources and up to three ranked seats.',
  draft: 'Match a Live hook for the champion and draft one message (message drafter) for the owner to approve.',
}

const PROCESS_INPUT_SCHEMAS: Record<ProcessKey, Record<string, unknown>> = {
  scout: { type: 'object', required: ['strategyId'], properties: { strategyId: { type: 'string' } } },
  research: {
    type: 'object',
    required: ['companyId', 'strategyId'],
    properties: { companyId: { type: 'string' }, strategyId: { type: 'string' } },
  },
  draft: { type: 'object', required: ['prospectId'], properties: { prospectId: { type: 'string' } } },
}

export function buildProcessTriggers(): ProcessTrigger[] {
  return [{ kind: 'manual', requireFeatures: [BIZDEV_AGENTS_FEATURES.run] }]
}

export async function enableBizdevWorkflowCommands(container: Resolver, tenantId: string): Promise<string[] | null> {
  const service = tryResolve<WorkflowCommandConfigService>(container, 'moduleConfigService')
  if (!service) return null
  const current = await readEnabledWorkflowCommandIds(service, tenantId)
  if (current && WORKFLOW_COMMAND_IDS.every((commandId) => current.includes(commandId))) return [...current]
  const base = current ?? listWorkflowSafeCommands().filter((command) => command.defaultEnabled === true).map((command) => command.commandId)
  const next = Array.from(new Set([...base, ...WORKFLOW_COMMAND_IDS]))
  await writeEnabledWorkflowCommandIds(service, tenantId, next)
  return next
}

type ModuleConfigRecordService = {
  getRecord: (moduleId: string, name: string, scope: { tenantId: string | null }) => Promise<{ value: unknown; source?: string } | null>
  setValue: (moduleId: string, name: string, value: unknown, scope?: { tenantId?: string | null }) => Promise<unknown>
}

export type DenyDomainsResult = 'already_denied' | 'merged_into_tenant_policy' | 'no_tenant_policy' | 'unavailable'

export async function ensureLinkedInDenied(container: Resolver, tenantId: string): Promise<DenyDomainsResult> {
  const service = tryResolve<ModuleConfigRecordService>(container, 'moduleConfigService')
  if (!service || typeof service.getRecord !== 'function') return 'unavailable'
  const record = await service.getRecord('agent_orchestrator', 'web_search', { tenantId })
  if (!record || record.source !== 'tenant' || !record.value || typeof record.value !== 'object') return 'no_tenant_policy'
  const value = record.value as Record<string, unknown>
  const guardrails = value.guardrails && typeof value.guardrails === 'object' ? (value.guardrails as Record<string, unknown>) : {}
  const current = Array.isArray(guardrails.denyDomains) ? guardrails.denyDomains.map((entry) => String(entry).toLowerCase()) : []
  if (LINKEDIN_DENY_DOMAINS.every((domain) => current.includes(domain))) return 'already_denied'
  const denyDomains = Array.from(new Set([...current, ...LINKEDIN_DENY_DOMAINS]))
  await service.setValue('agent_orchestrator', 'web_search', { ...value, guardrails: { ...guardrails, denyDomains } }, { tenantId })
  return 'merged_into_tenant_policy'
}

export async function findBizdevProcessDefinition(
  em: EntityManager,
  scope: BizdevScope,
  process: ProcessKey,
): Promise<ProcessDefinition | null> {
  return em.findOne(ProcessDefinition, {
    workflowId: PROCESS_WORKFLOW_IDS[process],
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    deletedAt: null,
  } as FilterQuery<ProcessDefinition>)
}

export type EnsureProcessesResult = {
  processes: Record<ProcessKey, string | null>
  enabledCommands: string[] | null
  principals: Array<{ agentId: string; userId: string }>
  denyDomains: DenyDomainsResult
}

async function ensureProcess(
  container: Resolver,
  em: EntityManager,
  scope: BizdevScope,
  process: ProcessKey,
  actorUserId: string | null,
): Promise<string | null> {
  const authoring = tryResolve<WorkflowDefinitionAuthoring>(container, 'workflowDefinitionAuthoring')
  if (!authoring) {
    logger.warn('workflowDefinitionAuthoring is unavailable; the BizDev processes were not seeded', scope)
    return null
  }
  const seed = WORKFLOW_SEEDS[process]
  const upsert = await authoring.upsertOwnedDefinition(em, {
    ownerModule: BIZDEV_AGENTS_MODULE_ID,
    ownerId: process,
    workflowId: seed.workflowId,
    workflowName: seed.workflowName,
    description: seed.description,
    definition: seed.definition,
    metadata: seed.metadata,
    grantedFeatures: null,
    enabled: true,
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    actorUserId,
  })
  if (!upsert.ok) logger.warn('A workflow with a BizDev workflow id is owned by someone else; left untouched', { ...scope, process })
  const uiMetadata = { processKey: PROCESS_NAMES[process], ownerModule: BIZDEV_AGENTS_MODULE_ID }
  const existing = await findBizdevProcessDefinition(em, scope, process)
  if (existing) {
    existing.triggers = buildProcessTriggers()
    existing.inputSchema = PROCESS_INPUT_SCHEMAS[process]
    existing.uiMetadata = uiMetadata
    await em.flush()
    return existing.id
  }
  const created = em.create(ProcessDefinition, {
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    name: PROCESS_NAMES[process],
    description: PROCESS_DESCRIPTIONS[process],
    workflowId: seed.workflowId,
    inputSchema: PROCESS_INPUT_SCHEMAS[process],
    triggers: buildProcessTriggers(),
    milestones: [],
    uiMetadata,
    enabled: true,
    createdBy: actorUserId,
  })
  em.persist(created)
  await em.flush()
  return created.id
}

export async function ensureBizdevProcesses(
  container: Resolver,
  em: EntityManager,
  scope: BizdevScope,
  options: { actorUserId?: string | null } = {},
): Promise<EnsureProcessesResult> {
  const principals = await provisionBizdevAgentPrincipals(container as unknown as AwilixContainer, scope)
  let enabledCommands: string[] | null = null
  try {
    enabledCommands = await enableBizdevWorkflowCommands(container, scope.tenantId)
  } catch (err) {
    logger.warn('Could not enable the BizDev workflow-safe commands', { ...scope, error: err instanceof Error ? err.message : String(err) })
  }
  let denyDomains: DenyDomainsResult = 'unavailable'
  try {
    denyDomains = await ensureLinkedInDenied(container, scope.tenantId)
  } catch (err) {
    logger.warn('Could not merge the LinkedIn deny list into the web-search policy', { ...scope, error: err instanceof Error ? err.message : String(err) })
  }
  const processes = {} as Record<ProcessKey, string | null>
  for (const process of PROCESS_KEYS) {
    processes[process] = await ensureProcess(container, em, scope, process, options.actorUserId ?? null)
  }
  return { processes, enabledCommands, principals, denyDomains }
}
