import type { AwilixContainer } from 'awilix'
import type { CommandBus, CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import type { CrmDemoScope } from './route'

export function buildSystemContext(container: AwilixContainer, scope: CrmDemoScope): CommandRuntimeContext {
  return {
    container,
    auth: null,
    organizationScope: {
      selectedId: scope.organizationId,
      filterIds: [scope.organizationId],
      allowedIds: [scope.organizationId],
      tenantId: scope.tenantId,
    },
    selectedOrganizationId: scope.organizationId,
    organizationIds: [scope.organizationId],
    syncOrigin: 'crm_demo',
    systemActor: true,
  }
}

export async function runCommand<TInput, TResult>(
  container: AwilixContainer,
  scope: CrmDemoScope,
  commandId: string,
  input: TInput,
): Promise<TResult> {
  const commandBus = container.resolve<CommandBus>('commandBus')
  const { result } = await commandBus.execute<TInput, TResult>(commandId, {
    input,
    ctx: buildSystemContext(container, scope),
  })
  return result
}
