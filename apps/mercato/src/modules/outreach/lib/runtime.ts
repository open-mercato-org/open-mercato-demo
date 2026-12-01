import type { AwilixContainer } from 'awilix'
import type { CommandBus, CommandRuntimeContext } from '@open-mercato/shared/lib/commands'

export type Resolver = {
  resolve: <T = unknown>(name: string) => T
}

export type OutreachScope = {
  tenantId: string
  organizationId: string
}

export function tryResolve<T>(container: Resolver, name: string): T | null {
  try {
    const resolved = container.resolve<T>(name)
    return resolved ?? null
  } catch {
    return null
  }
}

export function buildSystemCommandContext(container: Resolver, scope: OutreachScope): CommandRuntimeContext {
  return {
    container: container as unknown as AwilixContainer,
    auth: null,
    organizationScope: null,
    selectedOrganizationId: scope.organizationId,
    organizationIds: [scope.organizationId],
    systemActor: true,
  }
}

export function withoutRequest(ctx: CommandRuntimeContext): CommandRuntimeContext {
  return { ...ctx, request: undefined }
}

export async function executeCommand<TInput, TResult>(
  ctx: CommandRuntimeContext,
  commandId: string,
  input: TInput,
): Promise<TResult> {
  const commandBus = ctx.container.resolve('commandBus') as CommandBus
  const { result } = await commandBus.execute<TInput, TResult>(commandId, { input, ctx })
  return result
}
