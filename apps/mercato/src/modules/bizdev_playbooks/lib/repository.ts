import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import { findOneWithDecryption, findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { BizdevHook, BizdevStrategy, BizdevStrategyVersion } from '../data/entities'

export type PlaybookScope = {
  tenantId: string
  organizationId: string
}

export async function loadStrategy(em: EntityManager, scope: PlaybookScope, id: string): Promise<BizdevStrategy | null> {
  return findOneWithDecryption(
    em,
    BizdevStrategy,
    { id, tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null },
    {},
    scope,
  )
}

export async function loadVersion(em: EntityManager, scope: PlaybookScope, id: string): Promise<BizdevStrategyVersion | null> {
  return findOneWithDecryption(
    em,
    BizdevStrategyVersion,
    { id, tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null },
    {},
    scope,
  )
}

export async function loadVersionsForStrategy(
  em: EntityManager,
  scope: PlaybookScope,
  strategyId: string,
): Promise<BizdevStrategyVersion[]> {
  return findWithDecryption(
    em,
    BizdevStrategyVersion,
    { strategyId, tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null },
    { orderBy: { versionNumber: 'desc' }, limit: 500 },
    scope,
  )
}

export async function loadDraftVersion(
  em: EntityManager,
  scope: PlaybookScope,
  strategyId: string,
): Promise<BizdevStrategyVersion | null> {
  return findOneWithDecryption(
    em,
    BizdevStrategyVersion,
    { strategyId, status: 'draft', tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null },
    {},
    scope,
  )
}

export async function loadPublishedVersion(
  em: EntityManager,
  scope: PlaybookScope,
  strategyId: string,
): Promise<BizdevStrategyVersion | null> {
  return findOneWithDecryption(
    em,
    BizdevStrategyVersion,
    { strategyId, status: 'published', tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null },
    {},
    scope,
  )
}

export async function nextVersionNumber(em: EntityManager, scope: PlaybookScope, strategyId: string): Promise<number> {
  const rows = await findWithDecryption(
    em,
    BizdevStrategyVersion,
    { strategyId, tenantId: scope.tenantId, organizationId: scope.organizationId },
    { orderBy: { versionNumber: 'desc' }, limit: 1 },
    scope,
  )
  return (rows[0]?.versionNumber ?? 0) + 1
}

export async function loadHook(em: EntityManager, scope: PlaybookScope, id: string): Promise<BizdevHook | null> {
  return findOneWithDecryption(
    em,
    BizdevHook,
    { id, tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null },
    {},
    scope,
  )
}

export type LiveHookScope = {
  strategyId?: string | null
  includeGlobal?: boolean
}

export const LIVE_HOOK_LIMIT = 200

export async function loadLiveHooks(
  em: EntityManager,
  scope: PlaybookScope,
  filter: LiveHookScope = {},
): Promise<BizdevHook[]> {
  const includeGlobal = filter.includeGlobal ?? true
  const where: FilterQuery<BizdevHook> = {
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    deletedAt: null,
    status: 'live',
  }
  if (filter.strategyId !== undefined) {
    const strategyFilter = filter.strategyId
      ? includeGlobal
        ? { $or: [{ strategyId: filter.strategyId }, { strategyId: null }] }
        : { strategyId: filter.strategyId }
      : { strategyId: null }
    Object.assign(where, strategyFilter)
  }
  return findWithDecryption(
    em,
    BizdevHook,
    where,
    { orderBy: { priority: 'desc', updatedAt: 'desc' }, limit: LIVE_HOOK_LIMIT },
    scope,
  )
}
