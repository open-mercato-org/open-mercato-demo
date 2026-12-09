import type { AwilixContainer } from 'awilix'
import type { CommandBus, CommandRuntimeContext } from '@open-mercato/shared/lib/commands'

export type SelenaScope = {
  tenantId: string
  organizationId: string
}

export function buildSelenaSystemContext(container: AwilixContainer, scope: SelenaScope): CommandRuntimeContext {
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
    syncOrigin: 'selena_demo',
    systemActor: true,
  }
}

export async function runSelenaCommand<TInput, TResult>(
  container: AwilixContainer,
  scope: SelenaScope,
  commandId: string,
  input: TInput,
): Promise<TResult> {
  const commandBus = container.resolve<CommandBus>('commandBus')
  const { result } = await commandBus.execute<TInput, TResult>(commandId, {
    input,
    ctx: buildSelenaSystemContext(container, scope),
  })
  return result
}
