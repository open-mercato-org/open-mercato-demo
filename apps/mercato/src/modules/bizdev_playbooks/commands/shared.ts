import type { EntityManager } from '@mikro-orm/postgresql'
import type { CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import type { CrudEmitContext, CrudEventsConfig, CrudIndexerConfig } from '@open-mercato/shared/lib/crud/types'
import type { DataEngine } from '@open-mercato/shared/lib/data/engine'
import { emitCrudSideEffects, emitCrudUndoSideEffects } from '@open-mercato/shared/lib/commands/helpers'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { enforceCommandOptimisticLockWithGuards } from '@open-mercato/shared/lib/crud/optimistic-lock-command'
import type { z } from 'zod'
import type { BizdevHook, BizdevStrategy, BizdevStrategyVersion } from '../data/entities'
import type { PlaybookScope } from '../lib/repository'

export const STRATEGY_ENTITY_ID = 'bizdev_playbooks:bizdev_strategy' as const
export const STRATEGY_VERSION_ENTITY_ID = 'bizdev_playbooks:bizdev_strategy_version' as const
export const HOOK_ENTITY_ID = 'bizdev_playbooks:bizdev_hook' as const

export const STRATEGY_RESOURCE_KIND = 'bizdev_playbooks.strategy'
export const STRATEGY_VERSION_RESOURCE_KIND = 'bizdev_playbooks.strategy_version'
export const HOOK_RESOURCE_KIND = 'bizdev_playbooks.hook'

export function ensureScope(ctx: CommandRuntimeContext): PlaybookScope {
  const tenantId = ctx.auth?.tenantId ?? null
  if (!tenantId) throw new CrudHttpError(400, { error: 'bizdev_playbooks.errors.tenantRequired' })
  const organizationId = ctx.selectedOrganizationId ?? ctx.auth?.orgId ?? null
  if (!organizationId) throw new CrudHttpError(400, { error: 'bizdev_playbooks.errors.organizationRequired' })
  return { tenantId, organizationId }
}

export function resolveUndoScope(
  ctx: CommandRuntimeContext,
  snapshot?: { tenantId?: string | null; organizationId?: string | null } | null,
): PlaybookScope {
  const scope = ensureScope(ctx)
  const tenantId = snapshot?.tenantId ?? scope.tenantId
  if (tenantId !== scope.tenantId) {
    throw new CrudHttpError(403, { error: 'bizdev_playbooks.errors.undoScopeMismatch' })
  }
  let organizationId = scope.organizationId
  if (snapshot?.organizationId) {
    const allowed = Array.isArray(ctx.organizationIds) ? ctx.organizationIds : null
    if (allowed && allowed.length > 0 && !allowed.includes(snapshot.organizationId)) {
      throw new CrudHttpError(403, { error: 'bizdev_playbooks.errors.undoScopeMismatch' })
    }
    organizationId = snapshot.organizationId
  }
  return { tenantId, organizationId }
}

export async function enforcePlaybookOptimisticLock(
  ctx: CommandRuntimeContext,
  record: { id: string; updatedAt?: Date | string | null } | null | undefined,
  resourceKind: string,
): Promise<void> {
  if (!record) return
  await enforceCommandOptimisticLockWithGuards(ctx.container, {
    resourceKind,
    resourceId: record.id,
    current: record.updatedAt ?? null,
    request: ctx.request ?? null,
  })
}

export function resolveEm(ctx: CommandRuntimeContext): EntityManager {
  return ctx.container.resolve('em') as EntityManager
}

export function resolveDataEngine(ctx: CommandRuntimeContext): DataEngine {
  return ctx.container.resolve('dataEngine') as DataEngine
}

export function validationError(messageKey: string, extra?: Record<string, unknown>): CrudHttpError {
  return new CrudHttpError(422, { error: messageKey, ...(extra ?? {}) })
}

export function parseOrThrow<TSchema extends z.ZodTypeAny>(schema: TSchema, input: unknown): z.infer<TSchema> {
  const parsed = schema.safeParse(input)
  if (parsed.success) return parsed.data
  const fieldErrors: Record<string, string> = {}
  for (const issue of parsed.error.issues) {
    const path = issue.path.join('.') || '_root'
    if (!fieldErrors[path]) fieldErrors[path] = issue.message
  }
  const first = parsed.error.issues[0]?.message ?? 'bizdev_playbooks.errors.invalidInput'
  const error = first.startsWith('bizdev_playbooks.') ? first : 'bizdev_playbooks.errors.invalidInput'
  throw new CrudHttpError(422, { error, code: 'validation_failed', fieldErrors })
}

export const strategyCrudEvents: CrudEventsConfig<BizdevStrategy> = {
  module: 'bizdev_playbooks',
  entity: 'strategy',
  persistent: true,
  buildPayload: (ctx: CrudEmitContext<BizdevStrategy>) => ({
    id: ctx.identifiers.id,
    tenantId: ctx.identifiers.tenantId,
    organizationId: ctx.identifiers.organizationId,
    status: ctx.entity?.status ?? null,
    currentVersionId: ctx.entity?.currentVersionId ?? null,
  }),
}

export const strategyCrudIndexer: CrudIndexerConfig<BizdevStrategy> = { entityType: STRATEGY_ENTITY_ID }

export const strategyVersionCrudEvents: CrudEventsConfig<BizdevStrategyVersion> = {
  module: 'bizdev_playbooks',
  entity: 'strategy_version',
  persistent: true,
  buildPayload: (ctx: CrudEmitContext<BizdevStrategyVersion>) => ({
    id: ctx.identifiers.id,
    tenantId: ctx.identifiers.tenantId,
    organizationId: ctx.identifiers.organizationId,
    strategyId: ctx.entity?.strategyId ?? null,
    versionNumber: ctx.entity?.versionNumber ?? null,
    status: ctx.entity?.status ?? null,
  }),
}

export const strategyVersionCrudIndexer: CrudIndexerConfig<BizdevStrategyVersion> = {
  entityType: STRATEGY_VERSION_ENTITY_ID,
}

export const hookCrudEvents: CrudEventsConfig<BizdevHook> = {
  module: 'bizdev_playbooks',
  entity: 'hook',
  persistent: true,
  buildPayload: (ctx: CrudEmitContext<BizdevHook>) => ({
    id: ctx.identifiers.id,
    tenantId: ctx.identifiers.tenantId,
    organizationId: ctx.identifiers.organizationId,
    strategyId: ctx.entity?.strategyId ?? null,
    status: ctx.entity?.status ?? null,
    channels: ctx.entity?.channels ? [...ctx.entity.channels] : [],
  }),
}

export const hookCrudIndexer: CrudIndexerConfig<BizdevHook> = { entityType: HOOK_ENTITY_ID }

export async function emitEntityChange<TEntity>(
  ctx: CommandRuntimeContext,
  options: {
    action: 'created' | 'updated' | 'deleted'
    entity: TEntity | null
    id: string
    scope: PlaybookScope
    events?: CrudEventsConfig<TEntity>
    indexer: CrudIndexerConfig<TEntity>
    undo?: boolean
  },
): Promise<void> {
  const identifiers = { id: options.id, tenantId: options.scope.tenantId, organizationId: options.scope.organizationId }
  if (options.undo) {
    await emitCrudUndoSideEffects({
      dataEngine: resolveDataEngine(ctx),
      action: options.action,
      entity: options.entity,
      identifiers,
      syncOrigin: ctx.syncOrigin,
      events: options.events,
      indexer: options.indexer,
    })
    return
  }
  if (!options.entity) return
  await emitCrudSideEffects({
    dataEngine: resolveDataEngine(ctx),
    action: options.action,
    entity: options.entity,
    identifiers,
    syncOrigin: ctx.syncOrigin,
    events: options.events,
    indexer: options.indexer,
  })
}
