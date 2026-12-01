import { createLogger } from '@open-mercato/shared/lib/logger'
import { PROSPECT_SERVICE_DI_KEY } from '../data/constants'
import type { DeliveryTeamHint } from './dealWon'
import { tryResolve, type DeliveryScope, type Resolver } from './runtime'

const logger = createLogger('delivery_projects').child({ component: 'prospects' })

export type DeliveryTeamRequest = DeliveryScope & {
  companyId: string | null
  personId: string | null
}

export type ProspectDeliveryTeamProvider = {
  resolveDeliveryTeam: (request: DeliveryTeamRequest) => Promise<DeliveryTeamHint | null>
}

function isTeamProvider(value: unknown): value is ProspectDeliveryTeamProvider {
  return !!value && typeof value === 'object' && typeof (value as { resolveDeliveryTeam?: unknown }).resolveDeliveryTeam === 'function'
}

function readUserId(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
}

export async function resolveDeliveryTeamHint(container: Resolver, request: DeliveryTeamRequest): Promise<DeliveryTeamHint | null> {
  const service = tryResolve<unknown>(container, PROSPECT_SERVICE_DI_KEY)
  if (!isTeamProvider(service)) return null
  try {
    const hint = await service.resolveDeliveryTeam(request)
    if (!hint) return null
    return {
      operatorUserId: readUserId(hint.operatorUserId),
      managerUserId: readUserId(hint.managerUserId),
    }
  } catch (err) {
    logger.warn('Prospect team lookup failed; continuing with the deal owner only', { err })
    return null
  }
}
