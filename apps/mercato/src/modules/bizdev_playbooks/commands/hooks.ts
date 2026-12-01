import type { CommandHandler, CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { registerCommand } from '@open-mercato/shared/lib/commands'
import { buildChanges, requireId } from '@open-mercato/shared/lib/commands/helpers'
import { extractUndoPayload, type UndoPayload } from '@open-mercato/shared/lib/commands/undo'
import { CrudHttpError, notFound } from '@open-mercato/shared/lib/crud/errors'
import { findOneWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import type { EntityManager } from '@mikro-orm/postgresql'
import { BizdevHook } from '../data/entities'
import {
  hookCreateSchema,
  hookSetStatusSchema,
  hookUpdateSchema,
  type ConditionNode,
  type HookStatus,
} from '../data/validators'
import { validateHookCondition } from '../lib/conditionValidation'
import { changedFrozenFields, collectGoLiveIssues, normalizeFigureValue } from '../lib/hookRules'
import { loadHook, loadStrategy, type PlaybookScope } from '../lib/repository'
import { serializeHook, type SerializedHook } from '../lib/serialization'
import { emitBizdevPlaybooksEvent } from '../events'
import {
  HOOK_RESOURCE_KIND,
  emitEntityChange,
  enforcePlaybookOptimisticLock,
  ensureScope,
  hookCrudEvents,
  hookCrudIndexer,
  parseOrThrow,
  resolveEm,
  resolveUndoScope,
  validationError,
} from './shared'

const HOOK_CHANGE_KEYS = [
  'strategyId',
  'title',
  'caseSummary',
  'publishedCaseUrl',
  'publishedFigures',
  'messageTemplate',
  'channels',
  'useWhen',
  'dontUseWhen',
  'priority',
  'status',
]

export type HookStatusChangeResult = {
  hook: BizdevHook
  previousStatus: HookStatus
  changed: boolean
}

export type HookUpdateResult = {
  hook: BizdevHook
  previousStatus: HookStatus
  demotedToDraft: boolean
}

function assertConditions(useWhen: ConditionNode | null | undefined, dontUseWhen: ConditionNode | null | undefined): void {
  const issues = [validateHookCondition('useWhen', useWhen), validateHookCondition('dontUseWhen', dontUseWhen)].filter(
    (issue): issue is NonNullable<typeof issue> => issue !== null,
  )
  if (!issues.length) return
  const fieldErrors: Record<string, string> = {}
  for (const issue of issues) fieldErrors[issue.field] = issue.errors.join('; ')
  throw validationError('bizdev_playbooks.errors.conditionInvalid', { code: 'condition_invalid', fieldErrors })
}

async function assertStrategyInScope(em: EntityManager, scope: PlaybookScope, strategyId: string | null | undefined): Promise<void> {
  if (!strategyId) return
  const strategy = await loadStrategy(em, scope, strategyId)
  if (!strategy) {
    throw validationError('bizdev_playbooks.errors.strategyNotFound', {
      fieldErrors: { strategyId: 'bizdev_playbooks.errors.strategyNotFound' },
    })
  }
}

function normalizeFigures<T extends { value: string; unit?: string | null }>(figures: T[]): T[] {
  return figures.map((figure) => ({ ...figure, value: normalizeFigureValue(figure.value), unit: figure.unit ?? null }))
}

function applyHookSnapshot(entity: BizdevHook, snapshot: SerializedHook): void {
  entity.strategyId = snapshot.strategyId
  entity.title = snapshot.title
  entity.caseSummary = snapshot.caseSummary
  entity.publishedCaseUrl = snapshot.publishedCaseUrl
  entity.publishedFigures = snapshot.publishedFigures
  entity.messageTemplate = snapshot.messageTemplate
  entity.channels = snapshot.channels
  entity.useWhen = snapshot.useWhen
  entity.dontUseWhen = snapshot.dontUseWhen
  entity.priority = snapshot.priority
  entity.status = snapshot.status
  entity.wentLiveAt = snapshot.wentLiveAt ? new Date(snapshot.wentLiveAt) : null
  entity.wentLiveByUserId = snapshot.wentLiveByUserId
}

async function emitHookUpdated(
  ctx: CommandRuntimeContext,
  hook: BizdevHook,
  scope: PlaybookScope,
  previousStatus: HookStatus,
  undo = false,
): Promise<void> {
  await emitEntityChange(ctx, { action: 'updated', entity: hook, id: hook.id, scope, indexer: hookCrudIndexer, undo })
  await emitBizdevPlaybooksEvent(
    'bizdev_playbooks.hook.updated',
    {
      id: hook.id,
      hookId: hook.id,
      strategyId: hook.strategyId ?? null,
      status: hook.status,
      previousStatus,
      statusChanged: previousStatus !== hook.status,
      channels: [...hook.channels],
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
    },
    { persistent: true, tenantId: scope.tenantId, organizationId: scope.organizationId },
  )
}

const createHookCommand: CommandHandler<Record<string, unknown>, BizdevHook> = {
  id: 'bizdev_playbooks.hook.create',
  isUndoable: true,
  async execute(rawInput, ctx) {
    const parsed = parseOrThrow(hookCreateSchema, rawInput)
    const scope = ensureScope(ctx)
    const em = resolveEm(ctx).fork()
    await assertStrategyInScope(em, scope, parsed.strategyId)
    assertConditions(parsed.useWhen, parsed.dontUseWhen)
    const hook = em.create(BizdevHook, {
      ...(parsed.id ? { id: parsed.id } : {}),
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      strategyId: parsed.strategyId ?? null,
      title: parsed.title,
      caseSummary: parsed.caseSummary ?? null,
      publishedCaseUrl: parsed.publishedCaseUrl ?? null,
      publishedFigures: normalizeFigures(parsed.publishedFigures ?? []),
      messageTemplate: parsed.messageTemplate ?? null,
      channels: parsed.channels ?? [],
      useWhen: parsed.useWhen ?? null,
      dontUseWhen: parsed.dontUseWhen ?? null,
      priority: parsed.priority ?? 0,
      status: 'draft',
    })
    em.persist(hook)
    await em.flush()
    await emitEntityChange(ctx, {
      action: 'created',
      entity: hook,
      id: hook.id,
      scope,
      events: hookCrudEvents,
      indexer: hookCrudIndexer,
    })
    return hook
  },
  captureAfter: (_input, result) => serializeHook(result),
  buildLog: async ({ result }) => {
    const { translate } = await resolveTranslations()
    const after = serializeHook(result)
    return {
      actionLabel: translate('bizdev_playbooks.audit.hook.create', 'Create hook'),
      resourceKind: HOOK_RESOURCE_KIND,
      resourceId: result.id,
      tenantId: result.tenantId,
      organizationId: result.organizationId,
      snapshotAfter: after,
      payload: { undo: { after } },
    }
  },
  async undo({ logEntry, ctx }) {
    const after = extractUndoPayload<UndoPayload<SerializedHook>>(logEntry)?.after ?? undefined
    const id = after?.id ?? logEntry.resourceId
    if (!id) throw new Error('[internal] Missing hook id for undo')
    const scope = resolveUndoScope(ctx, after)
    const em = resolveEm(ctx).fork()
    const hook = await loadHook(em, scope, id)
    if (!hook) return
    hook.deletedAt = new Date()
    await em.flush()
    await emitEntityChange(ctx, {
      action: 'deleted',
      entity: hook,
      id,
      scope,
      events: hookCrudEvents,
      indexer: hookCrudIndexer,
      undo: true,
    })
  },
}

const updateHookCommand: CommandHandler<Record<string, unknown>, HookUpdateResult> = {
  id: 'bizdev_playbooks.hook.update',
  isUndoable: true,
  async prepare(rawInput, ctx) {
    const parsed = parseOrThrow(hookUpdateSchema, rawInput)
    const scope = ensureScope(ctx)
    const existing = await loadHook(resolveEm(ctx).fork(), scope, parsed.id)
    if (!existing) throw notFound('bizdev_playbooks.errors.hookNotFound')
    await enforcePlaybookOptimisticLock(ctx, existing, HOOK_RESOURCE_KIND)
    return { before: serializeHook(existing) }
  },
  async execute(rawInput, ctx) {
    const parsed = parseOrThrow(hookUpdateSchema, rawInput)
    const scope = ensureScope(ctx)
    const em = resolveEm(ctx).fork()
    const hook = await loadHook(em, scope, parsed.id)
    if (!hook) throw notFound('bizdev_playbooks.errors.hookNotFound')
    if (parsed.strategyId !== undefined && parsed.strategyId !== hook.strategyId) {
      await assertStrategyInScope(em, scope, parsed.strategyId)
    }
    assertConditions(parsed.useWhen, parsed.dontUseWhen)
    const previousStatus = hook.status
    const figures = parsed.publishedFigures !== undefined ? normalizeFigures(parsed.publishedFigures) : undefined
    const frozenChanges = changedFrozenFields(
      { useWhen: hook.useWhen ?? null, dontUseWhen: hook.dontUseWhen ?? null, publishedFigures: hook.publishedFigures },
      { useWhen: parsed.useWhen, dontUseWhen: parsed.dontUseWhen, publishedFigures: figures },
    )
    if (parsed.strategyId !== undefined) hook.strategyId = parsed.strategyId ?? null
    if (parsed.title !== undefined) hook.title = parsed.title
    if (parsed.caseSummary !== undefined) hook.caseSummary = parsed.caseSummary ?? null
    if (parsed.publishedCaseUrl !== undefined) hook.publishedCaseUrl = parsed.publishedCaseUrl ?? null
    if (figures !== undefined) hook.publishedFigures = figures
    if (parsed.messageTemplate !== undefined) hook.messageTemplate = parsed.messageTemplate ?? null
    if (parsed.channels !== undefined) hook.channels = parsed.channels
    if (parsed.useWhen !== undefined) hook.useWhen = parsed.useWhen ?? null
    if (parsed.dontUseWhen !== undefined) hook.dontUseWhen = parsed.dontUseWhen ?? null
    if (parsed.priority !== undefined) hook.priority = parsed.priority
    const demotedToDraft =
      previousStatus === 'live' && (frozenChanges.length > 0 || collectGoLiveIssues(hook).length > 0)
    if (demotedToDraft) hook.status = 'draft'
    await em.flush()
    await emitHookUpdated(ctx, hook, scope, previousStatus)
    return { hook, previousStatus, demotedToDraft }
  },
  captureAfter: (_input, result) => serializeHook(result.hook),
  buildLog: async ({ result, snapshots }) => {
    const { translate } = await resolveTranslations()
    const before = snapshots.before as SerializedHook | undefined
    const after = serializeHook(result.hook)
    return {
      actionLabel: translate('bizdev_playbooks.audit.hook.update', 'Update hook'),
      resourceKind: HOOK_RESOURCE_KIND,
      resourceId: result.hook.id,
      tenantId: result.hook.tenantId,
      organizationId: result.hook.organizationId,
      changes: buildChanges(before ?? null, after as unknown as Record<string, unknown>, HOOK_CHANGE_KEYS),
      snapshotBefore: before ?? null,
      snapshotAfter: after,
      payload: { undo: { before: before ?? null, after } },
    }
  },
  async undo({ logEntry, ctx }) {
    const before = extractUndoPayload<UndoPayload<SerializedHook>>(logEntry)?.before ?? undefined
    if (!before?.id) throw new Error('[internal] Missing hook snapshot for undo')
    const scope = resolveUndoScope(ctx, before)
    const em = resolveEm(ctx).fork()
    const hook = await loadHook(em, scope, before.id)
    if (!hook) throw notFound('bizdev_playbooks.errors.hookNotFound')
    const previousStatus = hook.status
    applyHookSnapshot(hook, before)
    await em.flush()
    await emitHookUpdated(ctx, hook, scope, previousStatus, true)
  },
}

const setHookStatusCommand: CommandHandler<Record<string, unknown>, HookStatusChangeResult> = {
  id: 'bizdev_playbooks.hook.set_status',
  isUndoable: true,
  async prepare(rawInput, ctx) {
    const parsed = parseOrThrow(hookSetStatusSchema, rawInput)
    const scope = ensureScope(ctx)
    const existing = await loadHook(resolveEm(ctx).fork(), scope, parsed.id)
    if (!existing) throw notFound('bizdev_playbooks.errors.hookNotFound')
    await enforcePlaybookOptimisticLock(ctx, existing, HOOK_RESOURCE_KIND)
    return { before: serializeHook(existing) }
  },
  async execute(rawInput, ctx) {
    const parsed = parseOrThrow(hookSetStatusSchema, rawInput)
    const scope = ensureScope(ctx)
    const em = resolveEm(ctx).fork()
    const hook = await loadHook(em, scope, parsed.id)
    if (!hook) throw notFound('bizdev_playbooks.errors.hookNotFound')
    const previousStatus = hook.status
    if (previousStatus === parsed.status) return { hook, previousStatus, changed: false }
    if (parsed.status === 'live') {
      const missing = collectGoLiveIssues(hook)
      if (missing.length) {
        throw validationError('bizdev_playbooks.errors.hookNotPublishable', { code: 'hook_not_publishable', missing })
      }
      assertConditions(hook.useWhen, hook.dontUseWhen)
      hook.wentLiveAt = new Date()
      hook.wentLiveByUserId = ctx.auth?.sub ?? null
    }
    hook.status = parsed.status
    await em.flush()
    await emitHookUpdated(ctx, hook, scope, previousStatus)
    return { hook, previousStatus, changed: true }
  },
  captureAfter: (_input, result) => serializeHook(result.hook),
  buildLog: async ({ result, snapshots }) => {
    const { translate } = await resolveTranslations()
    const before = snapshots.before as SerializedHook | undefined
    const after = serializeHook(result.hook)
    return {
      actionLabel: translate('bizdev_playbooks.audit.hook.setStatus', 'Change hook status'),
      resourceKind: HOOK_RESOURCE_KIND,
      resourceId: result.hook.id,
      tenantId: result.hook.tenantId,
      organizationId: result.hook.organizationId,
      changes: { status: { from: result.previousStatus, to: result.hook.status } },
      snapshotBefore: before ?? null,
      snapshotAfter: after,
      payload: { undo: { before: before ?? null, after } },
    }
  },
  async undo({ logEntry, ctx }) {
    const before = extractUndoPayload<UndoPayload<SerializedHook>>(logEntry)?.before ?? undefined
    if (!before?.id) throw new Error('[internal] Missing hook snapshot for undo')
    const scope = resolveUndoScope(ctx, before)
    const em = resolveEm(ctx).fork()
    const hook = await loadHook(em, scope, before.id)
    if (!hook) throw notFound('bizdev_playbooks.errors.hookNotFound')
    const previousStatus = hook.status
    hook.status = before.status
    hook.wentLiveAt = before.wentLiveAt ? new Date(before.wentLiveAt) : null
    hook.wentLiveByUserId = before.wentLiveByUserId
    await em.flush()
    await emitHookUpdated(ctx, hook, scope, previousStatus, true)
  },
}

const deleteHookCommand: CommandHandler<{ body?: Record<string, unknown>; query?: Record<string, unknown> }, BizdevHook> = {
  id: 'bizdev_playbooks.hook.delete',
  isUndoable: true,
  async prepare(input, ctx) {
    const id = requireId(input, 'bizdev_playbooks.errors.idRequired')
    const scope = ensureScope(ctx)
    const existing = await loadHook(resolveEm(ctx).fork(), scope, id)
    if (!existing) return {}
    await enforcePlaybookOptimisticLock(ctx, existing, HOOK_RESOURCE_KIND)
    return { before: serializeHook(existing) }
  },
  async execute(input, ctx) {
    const id = requireId(input, 'bizdev_playbooks.errors.idRequired')
    const scope = ensureScope(ctx)
    const em = resolveEm(ctx).fork()
    const hook = await loadHook(em, scope, id)
    if (!hook) throw notFound('bizdev_playbooks.errors.hookNotFound')
    if (hook.status === 'live') {
      throw new CrudHttpError(409, { error: 'bizdev_playbooks.errors.hookLiveDelete', code: 'hook_live' })
    }
    hook.deletedAt = new Date()
    await em.flush()
    await emitEntityChange(ctx, {
      action: 'deleted',
      entity: hook,
      id,
      scope,
      events: hookCrudEvents,
      indexer: hookCrudIndexer,
    })
    return hook
  },
  buildLog: async ({ input, snapshots }) => {
    const { translate } = await resolveTranslations()
    const before = snapshots.before as SerializedHook | undefined
    return {
      actionLabel: translate('bizdev_playbooks.audit.hook.delete', 'Delete hook'),
      resourceKind: HOOK_RESOURCE_KIND,
      resourceId: requireId(input, 'bizdev_playbooks.errors.idRequired'),
      tenantId: before?.tenantId ?? null,
      organizationId: before?.organizationId ?? null,
      snapshotBefore: before ?? null,
      payload: { undo: { before: before ?? null } },
    }
  },
  async undo({ logEntry, ctx }) {
    const before = extractUndoPayload<UndoPayload<SerializedHook>>(logEntry)?.before ?? undefined
    if (!before?.id) throw new Error('[internal] Missing hook snapshot for undo')
    const scope = resolveUndoScope(ctx, before)
    const em = resolveEm(ctx).fork()
    const hook = await findOneWithDecryption(
      em,
      BizdevHook,
      { id: before.id, tenantId: scope.tenantId, organizationId: scope.organizationId },
      {},
      scope,
    )
    if (!hook) throw notFound('bizdev_playbooks.errors.hookNotFound')
    hook.deletedAt = null
    applyHookSnapshot(hook, before)
    await em.flush()
    await emitEntityChange(ctx, {
      action: 'created',
      entity: hook,
      id: hook.id,
      scope,
      events: hookCrudEvents,
      indexer: hookCrudIndexer,
      undo: true,
    })
  },
}

registerCommand(createHookCommand)
registerCommand(updateHookCommand)
registerCommand(setHookStatusCommand)
registerCommand(deleteHookCommand)
