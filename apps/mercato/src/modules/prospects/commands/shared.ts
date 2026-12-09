import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import type { AwilixContainer } from 'awilix'
import type { z } from 'zod'
import type { CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { ensureOrganizationScope, ensureTenantScope } from '@open-mercato/shared/lib/commands/scope'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { invalidateCrudCache } from '@open-mercato/shared/lib/crud/cache'
import { enforceCommandOptimisticLockWithGuards } from '@open-mercato/shared/lib/crud/optimistic-lock-command'
import { findOneWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import {
  Prospect,
  ProspectCompanyFact,
  ProspectCompanyProfile,
  ProspectSeat,
  ProspectTeamConnection,
} from '../data/entities'

export type ProspectsScope = { tenantId: string; organizationId: string }

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function parseCommandInput<T>(schema: z.ZodType<T>, rawInput: unknown): T {
  const result = schema.safeParse(rawInput ?? {})
  if (!result.success) {
    const fieldErrors: Record<string, string> = {}
    for (const issue of result.error.issues) {
      const key = issue.path.join('.')
      if (key && !fieldErrors[key]) fieldErrors[key] = issue.message
    }
    throw new CrudHttpError(400, { error: 'prospects.errors.invalidInput', fieldErrors })
  }
  return result.data
}

function readHint(value: unknown): string | null {
  return typeof value === 'string' && UUID_PATTERN.test(value.trim()) ? value.trim() : null
}

export function resolveScope(ctx: CommandRuntimeContext, hints?: unknown): ProspectsScope {
  const record = hints && typeof hints === 'object' ? (hints as Record<string, unknown>) : {}
  const tenantId = ctx.auth?.tenantId ?? readHint(record.tenantId)
  const organizationId =
    ctx.selectedOrganizationId ?? ctx.auth?.orgId ?? ctx.organizationScope?.selectedId ?? readHint(record.organizationId)
  if (!tenantId) throw new CrudHttpError(400, { error: '[internal] tenant scope required for prospects command' })
  if (!organizationId) throw new CrudHttpError(400, { error: '[internal] organization scope required for prospects command' })
  ensureTenantScope(ctx, tenantId)
  ensureOrganizationScope(ctx, organizationId)
  return { tenantId, organizationId }
}

export function resolveUndoScope(
  ctx: CommandRuntimeContext,
  snapshot: { tenantId?: string | null; organizationId?: string | null } | null | undefined,
): ProspectsScope {
  const scope = resolveScope(ctx, snapshot)
  if (snapshot?.tenantId && snapshot.tenantId !== scope.tenantId) {
    throw new CrudHttpError(403, { error: 'prospects.errors.forbidden' })
  }
  if (snapshot?.organizationId && snapshot.organizationId !== scope.organizationId) {
    throw new CrudHttpError(403, { error: 'prospects.errors.forbidden' })
  }
  return scope
}

export function actorUserId(ctx: CommandRuntimeContext): string | null {
  const sub = ctx.auth?.sub
  return typeof sub === 'string' && UUID_PATTERN.test(sub) ? sub : null
}

export function onBehalfOfUserId(ctx: CommandRuntimeContext): string | null {
  const value = ctx.runAs?.onBehalfOfUserId
  return typeof value === 'string' && UUID_PATTERN.test(value) ? value : null
}

export function forkEm(ctx: CommandRuntimeContext): EntityManager {
  return (ctx.container.resolve('em') as EntityManager).fork()
}

export function buildSystemCommandContext(container: AwilixContainer, scope: ProspectsScope): CommandRuntimeContext {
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
    systemActor: true,
  }
}

export function buildUserCommandContext(
  container: AwilixContainer,
  scope: ProspectsScope & { userId: string },
): CommandRuntimeContext {
  return {
    container,
    auth: {
      sub: scope.userId,
      tenantId: scope.tenantId,
      orgId: scope.organizationId,
      isSuperAdmin: false,
    },
    organizationScope: {
      selectedId: scope.organizationId,
      filterIds: [scope.organizationId],
      allowedIds: [scope.organizationId],
      tenantId: scope.tenantId,
    },
    selectedOrganizationId: scope.organizationId,
    organizationIds: [scope.organizationId],
  }
}

function scopedWhere(scope: ProspectsScope) {
  return { tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null }
}

export async function loadProspect(em: EntityManager, scope: ProspectsScope, id: string): Promise<Prospect | null> {
  return findOneWithDecryption(em, Prospect, { ...scopedWhere(scope), id } as FilterQuery<Prospect>, {}, scope)
}

export async function requireProspect(em: EntityManager, scope: ProspectsScope, id: string): Promise<Prospect> {
  const prospect = await loadProspect(em, scope, id)
  if (!prospect) throw new CrudHttpError(404, { error: 'prospects.errors.prospectNotFound' })
  return prospect
}

export async function requireFact(em: EntityManager, scope: ProspectsScope, id: string): Promise<ProspectCompanyFact> {
  const fact = await findOneWithDecryption(
    em,
    ProspectCompanyFact,
    { ...scopedWhere(scope), id } as FilterQuery<ProspectCompanyFact>,
    {},
    scope,
  )
  if (!fact) throw new CrudHttpError(404, { error: 'prospects.errors.factNotFound' })
  return fact
}

export async function requireSeat(em: EntityManager, scope: ProspectsScope, id: string): Promise<ProspectSeat> {
  const seat = await findOneWithDecryption(em, ProspectSeat, { ...scopedWhere(scope), id } as FilterQuery<ProspectSeat>, {}, scope)
  if (!seat) throw new CrudHttpError(404, { error: 'prospects.errors.seatNotFound' })
  return seat
}

export async function requireConnection(
  em: EntityManager,
  scope: ProspectsScope,
  id: string,
): Promise<ProspectTeamConnection> {
  const connection = await findOneWithDecryption(
    em,
    ProspectTeamConnection,
    { ...scopedWhere(scope), id } as FilterQuery<ProspectTeamConnection>,
    {},
    scope,
  )
  if (!connection) throw new CrudHttpError(404, { error: 'prospects.errors.connectionNotFound' })
  return connection
}

export async function loadProfile(
  em: EntityManager,
  scope: ProspectsScope,
  customerCompanyId: string,
  strategyId: string,
): Promise<ProspectCompanyProfile | null> {
  return findOneWithDecryption(
    em,
    ProspectCompanyProfile,
    { ...scopedWhere(scope), customerCompanyId, strategyId } as FilterQuery<ProspectCompanyProfile>,
    {},
    scope,
  )
}

export async function enforceProspectsOptimisticLock(
  ctx: CommandRuntimeContext,
  record: { id: string; updatedAt?: Date | string | null },
  resourceKind: string,
): Promise<void> {
  if (!ctx.request) return
  await enforceCommandOptimisticLockWithGuards(ctx.container, {
    resourceKind,
    resourceId: record.id,
    current: record.updatedAt ?? null,
    request: ctx.request,
  })
}

export async function invalidateProspectsCache(
  ctx: CommandRuntimeContext,
  resource: string,
  identifiers: { id: string; tenantId: string; organizationId: string },
  reason: string,
): Promise<void> {
  await invalidateCrudCache(ctx.container, resource, identifiers, identifiers.tenantId, reason)
}

export function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

export function isUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const code = (error as { code?: unknown }).code
  if (code === '23505') return true
  const name = (error as { name?: unknown }).name
  return name === 'UniqueConstraintViolationException'
}
