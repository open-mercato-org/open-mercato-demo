import type { EntityManager } from '@mikro-orm/postgresql'
import type { z } from 'zod'
import type { CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { ensureOrganizationScope, ensureTenantScope } from '@open-mercato/shared/lib/commands/scope'
import { emitCrudSideEffects, emitCrudUndoSideEffects } from '@open-mercato/shared/lib/commands/helpers'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { invalidateCrudCache } from '@open-mercato/shared/lib/crud/cache'
import { enforceCommandOptimisticLockWithGuards } from '@open-mercato/shared/lib/crud/optimistic-lock-command'
import type { CrudEventsConfig, CrudIndexerConfig } from '@open-mercato/shared/lib/crud/types'
import type { DataEngine } from '@open-mercato/shared/lib/data/engine'
import type { DeliveryScope } from '../lib/runtime'

export type ScopedRecord = {
  id: string
  tenantId: string
  organizationId: string
  updatedAt: Date
  deletedAt?: Date | null
}

export function parseCommandInput<T>(schema: z.ZodType<T>, rawInput: unknown): T {
  const result = schema.safeParse(rawInput ?? {})
  if (!result.success) {
    const fieldErrors: Record<string, string> = {}
    for (const issue of result.error.issues) {
      const key = issue.path.join('.')
      if (key && !fieldErrors[key]) fieldErrors[key] = issue.message
    }
    throw new CrudHttpError(400, { error: 'delivery_projects.errors.invalidInput', fieldErrors })
  }
  return result.data
}

function readHint(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
}

export function resolveScope(ctx: CommandRuntimeContext, hints?: unknown): DeliveryScope {
  const hintRecord = hints && typeof hints === 'object' ? (hints as Record<string, unknown>) : {}
  const tenantId = ctx.auth?.tenantId ?? readHint(hintRecord.tenantId)
  const organizationId = ctx.selectedOrganizationId ?? ctx.auth?.orgId ?? readHint(hintRecord.organizationId)
  if (!tenantId) throw new CrudHttpError(400, { error: '[internal] tenant scope required for delivery_projects command' })
  if (!organizationId) throw new CrudHttpError(400, { error: '[internal] organization scope required for delivery_projects command' })
  ensureTenantScope(ctx, tenantId)
  ensureOrganizationScope(ctx, organizationId)
  return { tenantId, organizationId }
}

export function resolveUndoScope(
  ctx: CommandRuntimeContext,
  snapshot: { tenantId?: string | null; organizationId?: string | null } | null | undefined,
): DeliveryScope {
  const scope = resolveScope(ctx, snapshot)
  if (snapshot?.tenantId && snapshot.tenantId !== scope.tenantId) {
    throw new CrudHttpError(403, { error: 'delivery_projects.errors.forbidden' })
  }
  if (snapshot?.organizationId && snapshot.organizationId !== scope.organizationId) {
    const allowed = Array.isArray(ctx.organizationIds) ? ctx.organizationIds : null
    if (allowed && !allowed.includes(snapshot.organizationId)) {
      throw new CrudHttpError(403, { error: 'delivery_projects.errors.forbidden' })
    }
    return { tenantId: scope.tenantId, organizationId: snapshot.organizationId }
  }
  return scope
}

export function forkEm(ctx: CommandRuntimeContext): EntityManager {
  return (ctx.container.resolve('em') as EntityManager).fork()
}

export async function enforceOptimisticLock(
  ctx: CommandRuntimeContext,
  record: { id: string; updatedAt?: Date | string | null },
  resourceKind: string,
): Promise<void> {
  await enforceCommandOptimisticLockWithGuards(ctx.container, {
    resourceKind,
    resourceId: record.id,
    current: record.updatedAt ?? null,
    request: ctx.request ?? null,
  })
}

export async function emitDeliveryCrud<TEntity extends ScopedRecord>(
  ctx: CommandRuntimeContext,
  options: {
    action: 'created' | 'updated' | 'deleted'
    entity: TEntity
    events: CrudEventsConfig<TEntity>
    indexer: CrudIndexerConfig<TEntity>
    resourceKind: string
    undo?: boolean
  },
): Promise<void> {
  const dataEngine = ctx.container.resolve('dataEngine') as DataEngine
  const identifiers = {
    id: options.entity.id,
    tenantId: options.entity.tenantId,
    organizationId: options.entity.organizationId,
  }
  const emit = options.undo ? emitCrudUndoSideEffects : emitCrudSideEffects
  await emit({
    dataEngine,
    action: options.action,
    entity: options.entity,
    identifiers,
    events: options.events,
    indexer: options.indexer,
    actorUserId: ctx.auth?.sub ?? null,
  })
  await invalidateCrudCache(ctx.container, options.resourceKind, identifiers, identifiers.tenantId, `${options.resourceKind}.${options.action}`)
}

export function readDeleteId(rawInput: unknown): unknown {
  const record = rawInput && typeof rawInput === 'object' ? (rawInput as Record<string, unknown>) : {}
  const body = record.body && typeof record.body === 'object' ? (record.body as Record<string, unknown>) : null
  const query = record.query && typeof record.query === 'object' ? (record.query as Record<string, unknown>) : null
  return record.id ?? body?.id ?? query?.id
}

export function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

export function toDateOrNull(value: string | null | undefined): Date | null {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}
