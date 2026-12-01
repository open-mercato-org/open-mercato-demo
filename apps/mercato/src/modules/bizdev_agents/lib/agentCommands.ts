import type { AwilixContainer } from 'awilix'
import type { CommandBus, CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { getWorkflowSafeCommand, type WorkflowSafeCommandDefinition } from '@open-mercato/core/modules/workflows/lib/workflow-safe-commands'
import { isWorkflowCommandEnabled } from '@open-mercato/core/modules/workflows/lib/workflow-command-enablement'
import { resolveWorkflowCommandPolicyForContainer } from '@open-mercato/core/modules/workflows/lib/workflow-command-settings'
import { resolveAgentPrincipal } from '@open-mercato/enterprise/modules/agent_orchestrator/lib/identity/agentPrincipalService'
import { AGENT_WRITE_COMMANDS, writerPrincipalId, type BizdevAgentId } from '../data/constants'
import type { BizdevScope, Resolver } from './peers'

export type AgentCommandRefusal =
  | 'not_workflow_safe'
  | 'not_allowed_for_agent'
  | 'not_enabled_for_tenant'
  | 'principal_missing'
  | 'principal_disabled'
  | 'principal_lacks_features'

export class AgentCommandRefusedError extends CrudHttpError {
  readonly refusal: AgentCommandRefusal

  constructor(refusal: AgentCommandRefusal, commandId: string) {
    super(403, { error: 'bizdev_agents.errors.agentCommandRefused', code: refusal, commandId })
    this.refusal = refusal
  }
}

export type AgentCommandDeps = {
  getCommand: (commandId: string) => WorkflowSafeCommandDefinition | null
  isEnabled: (command: WorkflowSafeCommandDefinition, tenantId: string) => Promise<boolean>
  resolvePrincipal: (scope: BizdevScope, agentId: BizdevAgentId) => Promise<{ userId: string; enabled: boolean } | null>
  hasFeatures: (userId: string, features: readonly string[], scope: BizdevScope) => Promise<boolean>
  execute: <TResult>(commandId: string, input: Record<string, unknown>, ctx: CommandRuntimeContext) => Promise<TResult>
}

type RbacLike = {
  userHasAllFeatures: (userId: string, required: string[], scope: { tenantId: string | null; organizationId: string | null }) => Promise<boolean>
}

export function createAgentCommandDeps(container: Resolver): AgentCommandDeps {
  return {
    getCommand: (commandId) => getWorkflowSafeCommand(commandId),
    isEnabled: async (command, tenantId) => {
      const policy = await resolveWorkflowCommandPolicyForContainer(container, tenantId)
      return isWorkflowCommandEnabled(command, policy)
    },
    resolvePrincipal: async (scope, agentId) => {
      const principal = await resolveAgentPrincipal(container as unknown as AwilixContainer, scope, writerPrincipalId(agentId))
      return principal ? { userId: principal.userId, enabled: principal.enabled } : null
    },
    hasFeatures: async (userId, features, scope) => {
      try {
        const rbac = container.resolve<RbacLike>('rbacService')
        return await rbac.userHasAllFeatures(userId, [...features], scope)
      } catch {
        return false
      }
    },
    execute: async <TResult,>(commandId: string, input: Record<string, unknown>, ctx: CommandRuntimeContext) => {
      const commandBus = container.resolve<CommandBus>('commandBus')
      const { result } = await commandBus.execute<Record<string, unknown>, TResult>(commandId, { input, ctx })
      return result
    },
  }
}

export type ExecuteAsAgentParams = {
  scope: BizdevScope
  agentId: BizdevAgentId
  onBehalfOfUserId: string | null
  commandId: string
  input: Record<string, unknown>
}

export function buildAgentCommandContext(
  container: Resolver,
  scope: BizdevScope,
  agentUserId: string,
  onBehalfOfUserId: string | null,
): CommandRuntimeContext {
  return {
    container: container as unknown as AwilixContainer,
    auth: { sub: agentUserId, tenantId: scope.tenantId, orgId: scope.organizationId, isSuperAdmin: false },
    organizationScope: {
      selectedId: scope.organizationId,
      filterIds: [scope.organizationId],
      allowedIds: [scope.organizationId],
      tenantId: scope.tenantId,
    },
    selectedOrganizationId: scope.organizationId,
    organizationIds: [scope.organizationId],
    runAs: { actorUserId: agentUserId, onBehalfOfUserId, source: 'agent' },
  }
}

export async function executeAsAgent<TResult>(
  container: Resolver,
  deps: AgentCommandDeps,
  params: ExecuteAsAgentParams,
): Promise<TResult> {
  const { scope, agentId, commandId } = params
  if (!AGENT_WRITE_COMMANDS[agentId].includes(commandId)) throw new AgentCommandRefusedError('not_allowed_for_agent', commandId)
  const command = deps.getCommand(commandId)
  if (!command) throw new AgentCommandRefusedError('not_workflow_safe', commandId)
  if (!(await deps.isEnabled(command, scope.tenantId))) throw new AgentCommandRefusedError('not_enabled_for_tenant', commandId)
  const principal = await deps.resolvePrincipal(scope, agentId)
  if (!principal) throw new AgentCommandRefusedError('principal_missing', commandId)
  if (!principal.enabled) throw new AgentCommandRefusedError('principal_disabled', commandId)
  if (!(await deps.hasFeatures(principal.userId, command.requiredFeatures, scope))) {
    throw new AgentCommandRefusedError('principal_lacks_features', commandId)
  }
  const ctx = buildAgentCommandContext(container, scope, principal.userId, params.onBehalfOfUserId)
  return deps.execute<TResult>(commandId, { ...params.input, tenantId: scope.tenantId, organizationId: scope.organizationId }, ctx)
}
