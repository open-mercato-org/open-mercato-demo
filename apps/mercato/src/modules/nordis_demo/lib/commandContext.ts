import type { AwilixContainer } from 'awilix'
import type { CommandBus, CommandRuntimeContext } from '@open-mercato/shared/lib/commands'

export type NordisScope = {
  tenantId: string
  organizationId: string
}

export function buildNordisSystemContext(container: AwilixContainer, scope: NordisScope): CommandRuntimeContext {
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
    syncOrigin: 'nordis_demo',
    systemActor: true,
  }
}

export async function runNordisCommand<TInput, TResult>(
  container: AwilixContainer,
  scope: NordisScope,
  commandId: string,
  input: TInput,
): Promise<TResult> {
  const commandBus = container.resolve<CommandBus>('commandBus')
  const { result } = await commandBus.execute<TInput, TResult>(commandId, {
    input,
    ctx: buildNordisSystemContext(container, scope),
  })
  return result
}
