import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import { findOneWithDecryption, findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { ACTIVE_DRAFT_STATUSES, type DraftChannel } from '../data/constants'
import { OutreachDraft, OutreachProspectHold, OutreachTouch } from '../data/entities'
import type { OutreachScope } from './runtime'

function scoped(scope: OutreachScope) {
  return { tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null }
}

export async function findDraft(em: EntityManager, scope: OutreachScope, id: string, includeDeleted = false): Promise<OutreachDraft | null> {
  const where: Record<string, unknown> = { id, tenantId: scope.tenantId, organizationId: scope.organizationId }
  if (!includeDeleted) where.deletedAt = null
  return findOneWithDecryption(em, OutreachDraft, where as FilterQuery<OutreachDraft>, {}, scope)
}

export async function findTouch(em: EntityManager, scope: OutreachScope, id: string, includeDeleted = false): Promise<OutreachTouch | null> {
  const where: Record<string, unknown> = { id, tenantId: scope.tenantId, organizationId: scope.organizationId }
  if (!includeDeleted) where.deletedAt = null
  return findOneWithDecryption(em, OutreachTouch, where as FilterQuery<OutreachTouch>, {}, scope)
}

export async function findActiveDrafts(
  em: EntityManager,
  scope: OutreachScope,
  filter: { prospectId?: string; channel?: DraftChannel; hookId?: string; prospectIds?: string[] },
): Promise<OutreachDraft[]> {
  const where: Record<string, unknown> = { ...scoped(scope), status: { $in: [...ACTIVE_DRAFT_STATUSES] } }
  if (filter.prospectId) where.prospectId = filter.prospectId
  if (filter.prospectIds) where.prospectId = { $in: filter.prospectIds }
  if (filter.channel) where.channel = filter.channel
  if (filter.hookId) where.hookId = filter.hookId
  return findWithDecryption(em, OutreachDraft, where as FilterQuery<OutreachDraft>, { orderBy: { createdAt: 'desc' } }, scope)
}

export async function findPendingConnectionRequest(
  em: EntityManager,
  scope: OutreachScope,
  prospectId: string,
): Promise<OutreachTouch | null> {
  const [touch] = await findWithDecryption(
    em,
    OutreachTouch,
    { ...scoped(scope), prospectId, action: 'connection_request', outcome: 'pending' } as FilterQuery<OutreachTouch>,
    { orderBy: { occurredAt: 'desc' }, limit: 1 },
    scope,
  )
  return touch ?? null
}

export async function listProspectTouches(em: EntityManager, scope: OutreachScope, prospectIds: string[]): Promise<OutreachTouch[]> {
  if (prospectIds.length === 0) return []
  return findWithDecryption(
    em,
    OutreachTouch,
    { ...scoped(scope), prospectId: { $in: prospectIds } } as FilterQuery<OutreachTouch>,
    { orderBy: { occurredAt: 'asc' } },
    scope,
  )
}

export async function findLatestHold(em: EntityManager, scope: OutreachScope, prospectId: string): Promise<OutreachProspectHold | null> {
  const [hold] = await findWithDecryption(
    em,
    OutreachProspectHold,
    { ...scoped(scope), prospectId } as FilterQuery<OutreachProspectHold>,
    { orderBy: { heldAt: 'desc' }, limit: 1 },
    scope,
  )
  return hold ?? null
}

export async function listLatestHolds(
  em: EntityManager,
  scope: OutreachScope,
  prospectIds: string[],
): Promise<Map<string, OutreachProspectHold>> {
  const result = new Map<string, OutreachProspectHold>()
  if (prospectIds.length === 0) return result
  const holds = await findWithDecryption(
    em,
    OutreachProspectHold,
    { ...scoped(scope), prospectId: { $in: prospectIds } } as FilterQuery<OutreachProspectHold>,
    { orderBy: { heldAt: 'desc' } },
    scope,
  )
  for (const hold of holds) if (!result.has(hold.prospectId)) result.set(hold.prospectId, hold)
  return result
}
