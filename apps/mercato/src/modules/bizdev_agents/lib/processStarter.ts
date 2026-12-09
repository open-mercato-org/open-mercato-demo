import { randomUUID } from 'node:crypto'
import type { AwilixContainer } from 'awilix'
import type { EntityManager } from '@mikro-orm/postgresql'
import type { CommandBus, CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { PROCESS_NAMES, type ProcessKey } from '../data/constants'
import { ensureBizdevProcesses, findBizdevProcessDefinition } from './processSeed'
import { recordPipelineUpdate, type PipelineSubject } from './projection'
import type { BizdevScope, Resolver } from './peers'

export type StartProcessParams = {
  scope: BizdevScope
  process: ProcessKey
  subject: PipelineSubject
  input: Record<string, string>
  onBehalfOfUserId: string | null
  idempotencyKey?: string | null
  links?: { customerCompanyId?: string | null; customerPersonId?: string | null; prospectId?: string | null; strategyId?: string | null }
  initialStep: string
}

export type StartProcessResult = { executionId: string; deduplicated: boolean }

const SOURCE_ENTITY_TYPES: Record<ProcessKey, string> = {
  scout: 'bizdev_playbooks:bizdev_strategy',
  research: 'customers:customer_entity',
  draft: 'prospects:prospect',
}

export function systemContext(container: Resolver, scope: BizdevScope): CommandRuntimeContext {
  return {
    container: container as unknown as AwilixContainer,
    auth: null,
    organizationScope: {
      selectedId: scope.organizationId,
      filterIds: [scope.organizationId],
      allowedIds: [scope.organizationId],
      tenantId: scope.tenantId,
    },
    selectedOrganizationId: scope.organizationId,
    organizationIds: [scope.organizationId],
    systemActor: true,
  }
}

export async function resolveProcessDefinitionId(
  container: Resolver,
  em: EntityManager,
  scope: BizdevScope,
  process: ProcessKey,
): Promise<string> {
  const existing = await findBizdevProcessDefinition(em, scope, process)
  if (existing) return existing.id
  await ensureBizdevProcesses(container, em, scope)
  const seeded = await findBizdevProcessDefinition(em, scope, process)
  if (!seeded) throw new CrudHttpError(503, { error: 'bizdev_agents.errors.processUnavailable', process: PROCESS_NAMES[process] })
  return seeded.id
}

export async function startBizdevProcess(container: Resolver, em: EntityManager, params: StartProcessParams): Promise<StartProcessResult> {
  const { scope, process } = params
  const processDefinitionId = await resolveProcessDefinitionId(container, em, scope, process)
  const commandBus = container.resolve<CommandBus>('commandBus')
  const { result } = await commandBus.execute<Record<string, unknown>, StartProcessResult>('agent_orchestrator.processes.startExecution', {
    input: {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      processDefinitionId,
      input: params.input,
      idempotencyKey: params.idempotencyKey ?? `${process}:${params.subject.id}:${randomUUID()}`,
      sourceEntityType: SOURCE_ENTITY_TYPES[process],
      sourceEntityId: params.subject.id,
      triggeredBy: params.onBehalfOfUserId ? { kind: 'manual', ref: params.onBehalfOfUserId } : { kind: 'system', ref: PROCESS_NAMES[process] },
    },
    ctx: systemContext(container, scope),
  })
  if (!result.deduplicated) {
    await recordPipelineUpdate(em, scope, params.subject, {
      process,
      step: params.initialStep,
      status: 'queued',
      processInstanceId: result.executionId,
      onBehalfOfUserId: params.onBehalfOfUserId,
      agentRunId: null,
      ...(params.links ?? {}),
    })
  }
  return result
}
