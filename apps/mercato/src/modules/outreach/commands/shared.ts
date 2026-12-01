import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import type { z } from 'zod'
import type { CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { ensureOrganizationScope, ensureTenantScope } from '@open-mercato/shared/lib/commands/scope'
import { emitCrudSideEffects, emitCrudUndoSideEffects } from '@open-mercato/shared/lib/commands/helpers'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { invalidateCrudCache } from '@open-mercato/shared/lib/crud/cache'
import { enforceCommandOptimisticLockWithGuards } from '@open-mercato/shared/lib/crud/optimistic-lock-command'
import type { CrudEventsConfig, CrudIndexerConfig } from '@open-mercato/shared/lib/crud/types'
import type { DataEngine } from '@open-mercato/shared/lib/data/engine'
import { findOneWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { User } from '@open-mercato/core/modules/auth/data/entities'
import type { GuardViolation } from '../lib/guards'
import type { OutreachScope } from '../lib/runtime'

export type ScopedRecord = {
  id: string
  tenantId: string
  organizationId: string
  updatedAt: Date
  deletedAt?: Date | null
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function parseCommandInput<T>(schema: z.ZodType<T>, rawInput: unknown): T {
  const result = schema.safeParse(rawInput ?? {})
  if (!result.success) {
    const fieldErrors: Record<string, string> = {}
    for (const issue of result.error.issues) {
      const key = issue.path.join('.')
      if (key && !fieldErrors[key]) fieldErrors[key] = issue.message
    }
    throw new CrudHttpError(400, { error: 'outreach.errors.invalidInput', fieldErrors })
  }
  return result.data
}

function readHint(value: unknown): string | null {
  return typeof value === 'string' && UUID_PATTERN.test(value.trim()) ? value.trim() : null
}

export function resolveScope(ctx: CommandRuntimeContext, hints?: unknown): OutreachScope {
  const record = hints && typeof hints === 'object' ? (hints as Record<string, unknown>) : {}
  const tenantId = ctx.auth?.tenantId ?? readHint(record.tenantId)
  const organizationId = ctx.selectedOrganizationId ?? ctx.auth?.orgId ?? readHint(record.organizationId)
  if (!tenantId) throw new CrudHttpError(400, { error: '[internal] tenant scope required for outreach command' })
  if (!organizationId) throw new CrudHttpError(400, { error: '[internal] organization scope required for outreach command' })
  ensureTenantScope(ctx, tenantId)
  ensureOrganizationScope(ctx, organizationId)
  return { tenantId, organizationId }
}

export function resolveUndoScope(
  ctx: CommandRuntimeContext,
  snapshot: { tenantId?: string | null; organizationId?: string | null } | null | undefined,
): OutreachScope {
  const scope = resolveScope(ctx, snapshot)
  if (snapshot?.tenantId && snapshot.tenantId !== scope.tenantId) {
    throw new CrudHttpError(403, { error: 'outreach.errors.forbidden' })
  }
  if (snapshot?.organizationId && snapshot.organizationId !== scope.organizationId) {
    throw new CrudHttpError(403, { error: 'outreach.errors.forbidden' })
  }
  return scope
}

export function actorUserId(ctx: CommandRuntimeContext): string | null {
  const sub = ctx.auth?.sub
  return typeof sub === 'string' && UUID_PATTERN.test(sub) ? sub : null
}

export function forkEm(ctx: CommandRuntimeContext): EntityManager {
  return (ctx.container.resolve('em') as EntityManager).fork()
}

export async function enforceOptimisticLock(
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

export async function emitOutreachCrud<TEntity extends ScopedRecord>(
  ctx: CommandRuntimeContext,
  options: {
    action: 'created' | 'updated' | 'deleted'
    entity: TEntity
    events?: CrudEventsConfig<TEntity>
    indexer: CrudIndexerConfig<TEntity>
    resourceKind: string
    undo?: boolean
  },
): Promise<void> {
  const dataEngine = ctx.container.resolve('dataEngine') as DataEngine
  const identifiers = { id: options.entity.id, tenantId: options.entity.tenantId, organizationId: options.entity.organizationId }
  const emit = options.undo ? emitCrudUndoSideEffects : emitCrudSideEffects
  await emit({
    dataEngine,
    action: options.action,
    entity: options.entity,
    identifiers,
    ...(options.events ? { events: options.events } : {}),
    indexer: options.indexer,
    actorUserId: ctx.auth?.sub ?? null,
  })
  await invalidateCrudCache(ctx.container, options.resourceKind, identifiers, identifiers.tenantId, `${options.resourceKind}.${options.action}`)
}

export async function isAgentPrincipal(em: EntityManager, scope: OutreachScope, userId: string | null): Promise<boolean> {
  if (!userId) return false
  const user = await findOneWithDecryption(
    em,
    User,
    { id: userId, tenantId: scope.tenantId, deletedAt: null } as FilterQuery<User>,
    {},
    scope,
  )
  return user?.kind === 'agent'
}

type RbacLike = {
  userHasAllFeatures: (userId: string, features: string[], scope: { tenantId: string | null; organizationId: string | null }) => Promise<boolean>
}

export async function userHasFeatures(
  ctx: CommandRuntimeContext,
  userId: string | null,
  features: readonly string[],
  scope: OutreachScope,
): Promise<boolean> {
  if (!userId) return false
  let rbac: RbacLike | null = null
  try {
    rbac = ctx.container.resolve('rbacService') as RbacLike
  } catch {
    return false
  }
  if (!rbac || typeof rbac.userHasAllFeatures !== 'function') return false
  return rbac.userHasAllFeatures(userId, [...features], scope)
}

const GUARD_MESSAGES: Record<GuardViolation['code'], [string, string]> = {
  prospect_on_hold: ['outreach.errors.prospectOnHold', 'This prospect is on hold. Resume outreach before drafting a new message.'],
  connection_pending: ['outreach.errors.connectionPending', 'A connection request is still pending. Log its outcome before doing anything else.'],
  text_limit: ['outreach.errors.textLimit', '{count} / {limit} characters. Shorten the text; it is never truncated.'],
  hook_not_live: ['outreach.errors.hookNotLive', 'The hook is not Live for this channel.'],
  draft_requires_confirmed_facts: ['outreach.errors.factsNotConfirmed', 'A draft needs at least one confirmed fact of this company.'],
  hook_no_longer_matches: ['outreach.errors.hookNoLongerMatches', 'The hook no longer matches this prospect.'],
  unlabelled_number: ['outreach.errors.unlabelledNumber', '{token} is not a published figure of this hook. Allowed: {allowed}'],
}

export async function throwGuardViolation(violation: GuardViolation): Promise<never> {
  const { translate } = await resolveTranslations()
  const [key, fallback] = GUARD_MESSAGES[violation.code]
  const allowed = Array.isArray(violation.details.allowed) ? (violation.details.allowed as string[]).join(', ') : ''
  const params: Record<string, string> = {
    count: String(violation.details.count ?? ''),
    limit: String(violation.details.limit ?? ''),
    token: String(violation.details.token ?? ''),
    allowed: allowed || translate('outreach.errors.noFigures', 'none'),
  }
  let message = translate(key, fallback, params)
  if (violation.code === 'text_limit' && violation.details.reason === 'required') {
    message = translate('outreach.errors.textRequired', 'This field is required for the channel.')
  } else if (violation.code === 'text_limit' && violation.details.reason === 'not_allowed') {
    message = translate('outreach.errors.subjectNotAllowed', 'Only email drafts have a subject.')
  }
  throw new CrudHttpError(violation.status, {
    error: message,
    code: violation.code,
    details: violation.details,
    ...(violation.field ? { fieldErrors: { [violation.field]: message } } : {}),
  })
}

export async function throwAccessDenied(code: 'agent_not_allowed' | 'not_owner_or_operator' | 'not_owner_or_manager'): Promise<never> {
  const { translate } = await resolveTranslations()
  const messages: Record<typeof code, [string, string]> = {
    agent_not_allowed: ['outreach.errors.agentNotAllowed', 'Agents cannot approve drafts or log touches.'],
    not_owner_or_operator: ['outreach.errors.notOwnerOrOperator', 'Only the prospect owner or the delegated operator can do this.'],
    not_owner_or_manager: ['outreach.errors.notOwnerOrManager', 'Only the prospect owner or a manager can resume outreach.'],
  }
  const [key, fallback] = messages[code]
  throw new CrudHttpError(403, { error: translate(key, fallback), code })
}

export function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}
