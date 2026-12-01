import type { CommandBus } from '@open-mercato/shared/lib/commands'
import { runRouteMutationGuards } from '@open-mercato/shared/lib/crud/route-mutation-guard'
import type { DeliveryRouteContext } from './routeContext'

export type GuardedCommandOutcome<TResult> =
  | { ok: true; result: TResult }
  | { ok: false; response: Response }

export async function runGuardedCommand<TInput extends Record<string, unknown>, TResult>(
  req: Request,
  context: DeliveryRouteContext,
  options: {
    commandId: string
    resourceKind: string
    resourceId: string | null
    operation: 'create' | 'update' | 'delete' | 'custom'
    input: TInput
    reparse: (payload: Record<string, unknown>) => TInput
  },
): Promise<GuardedCommandOutcome<TResult>> {
  const guarded = await runRouteMutationGuards({
    container: context.ctx.container,
    req,
    auth: { userId: context.userId, tenantId: context.tenantId, organizationId: context.organizationId },
    input: {
      resourceKind: options.resourceKind,
      resourceId: options.resourceId ?? undefined,
      operation: options.operation,
      mutationPayload: { ...options.input },
    },
  })
  if (!guarded.ok) return { ok: false, response: guarded.response }
  const commandInput = guarded.modifiedPayload ? options.reparse({ ...options.input, ...guarded.modifiedPayload }) : options.input
  const commandBus = context.ctx.container.resolve('commandBus') as CommandBus
  const { result } = await commandBus.execute<TInput, TResult>(options.commandId, { input: commandInput, ctx: context.ctx })
  await guarded.runAfterSuccess()
  return { ok: true, result }
}
