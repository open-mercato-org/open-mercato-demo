import type { CommandBus, CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { getTelemetryRuntime } from '@open-mercato/shared/lib/telemetry/runtime'
import type { RescoreTarget, RescoreSummary } from './rescore'

const logger = createLogger('prospects').child({ component: 'rescore' })

export async function rescoreAfterWrite(
  ctx: CommandRuntimeContext,
  scope: { tenantId: string; organizationId: string },
  target: RescoreTarget,
): Promise<RescoreSummary | null> {
  if (!target.prospectIds?.length && !target.customerCompanyId && !target.customerPersonId) return null
  try {
    const commandBus = ctx.container.resolve('commandBus') as CommandBus
    const { result } = await commandBus.execute<Record<string, unknown>, RescoreSummary>('prospects.prospect.rescore', {
      input: { ...target, tenantId: scope.tenantId, organizationId: scope.organizationId },
      ctx: { ...ctx, request: undefined },
    })
    return result
  } catch (error) {
    logger.error('Inline re-score failed', { err: error, target })
    getTelemetryRuntime()?.reportError(error, { module: 'prospects', code: 'prospects.rescore_failed' })
    return null
  }
}
