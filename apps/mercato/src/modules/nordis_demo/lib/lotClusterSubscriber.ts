import type { EntityManager } from '@mikro-orm/postgresql'
import type { AwilixContainer } from 'awilix'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { reportError } from '@open-mercato/telemetry'
import { emitNordisDemoEvent } from '../events'
import { evaluateLotClusterForClaim, resolveLotAlertOrganizationId } from './lotAlerts'
import { findNordisTenantId } from './seedTenant'

const logger = createLogger('nordis_demo').child({ component: 'lot-cluster' })

export type SubscriberContext = {
  resolve: <T = unknown>(name: string) => T
  container?: unknown
  tenantId?: string | null
}

function readString(payload: unknown, key: string): string | null {
  if (!payload || typeof payload !== 'object') return null
  const value = (payload as Record<string, unknown>)[key]
  return typeof value === 'string' && value.length > 0 ? value : null
}

function resolveContainer(ctx: SubscriberContext): Pick<AwilixContainer, 'resolve'> {
  const candidate = ctx.container
  if (candidate && typeof candidate === 'object' && typeof (candidate as { resolve?: unknown }).resolve === 'function') {
    return candidate as Pick<AwilixContainer, 'resolve'>
  }
  return { resolve: ctx.resolve } as Pick<AwilixContainer, 'resolve'>
}

export async function handleClaimChangedForLotCluster(payload: unknown, ctx: SubscriberContext): Promise<void> {
  const claimId = readString(payload, 'claimId') ?? readString(payload, 'id')
  const tenantId = readString(payload, 'tenantId') ?? (typeof ctx.tenantId === 'string' ? ctx.tenantId : null)
  if (!claimId || !tenantId) return
  try {
    const em = ctx.resolve<EntityManager>('em').fork()
    const nordisTenantId = await findNordisTenantId(em)
    if (nordisTenantId !== tenantId) return
    const results = await evaluateLotClusterForClaim({ em, container: resolveContainer(ctx), tenantId, claimId })
    const organizationId = await resolveLotAlertOrganizationId(em, tenantId)
    if (!organizationId) return
    for (const { action } of results) {
      if (action.kind === 'create') {
        logger.info('Lot claim cluster detected', { lotNumber: action.record.lotNumber, claims: action.record.claimIds.length })
        await emitNordisDemoEvent(
          'nordis_demo.lot_cluster.detected',
          {
            alertId: action.record.alertId,
            lotNumber: action.record.lotNumber,
            claimIds: action.record.claimIds,
            countries: action.record.countries,
            tenantId,
            organizationId,
          },
          { tenantId, organizationId, persistent: true },
        )
      } else if (action.kind === 'attach') {
        await emitNordisDemoEvent(
          'nordis_demo.lot_alert.updated',
          { alertId: action.record.alertId, lotNumber: action.record.lotNumber, claimId, tenantId, organizationId },
          { tenantId, organizationId },
        )
      }
    }
  } catch (error) {
    reportError(error, { module: 'nordis_demo', code: 'nordis_demo.lot_cluster_failed', logger })
  }
}
