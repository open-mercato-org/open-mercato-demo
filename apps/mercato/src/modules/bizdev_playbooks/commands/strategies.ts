import type { CommandHandler } from '@open-mercato/shared/lib/commands'
import { registerCommand } from '@open-mercato/shared/lib/commands'
import { buildChanges, requireId } from '@open-mercato/shared/lib/commands/helpers'
import { extractUndoPayload, type UndoPayload } from '@open-mercato/shared/lib/commands/undo'
import { notFound } from '@open-mercato/shared/lib/crud/errors'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { findOneWithDecryption, findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { BizdevStrategy, BizdevStrategyVersion } from '../data/entities'
import {
  DEFAULT_VERSION_CONTENT,
  strategyArchiveSchema,
  strategyCreateSchema,
  strategyUpdateSchema,
  strategyVersionContentSchema,
  type StrategyVersionContent,
} from '../data/validators'
import { computeContentHash } from '../lib/canonicalHash'
import { loadStrategy, loadVersionsForStrategy } from '../lib/repository'
import { serializeStrategy, toThresholdColumn, type SerializedStrategy } from '../lib/serialization'
import {
  STRATEGY_RESOURCE_KIND,
  emitEntityChange,
  enforcePlaybookOptimisticLock,
  ensureScope,
  parseOrThrow,
  resolveEm,
  resolveUndoScope,
  strategyCrudEvents,
  strategyCrudIndexer,
  strategyVersionCrudEvents,
  strategyVersionCrudIndexer,
} from './shared'

const STRATEGY_CHANGE_KEYS = ['name', 'description', 'managerUserId', 'status']

type StrategyCreateResult = { strategy: BizdevStrategy; draft: BizdevStrategyVersion }
type StrategyDeleteSnapshot = SerializedStrategy & { deletedVersionIds: string[] }
type StrategyDeleteResult = { strategy: BizdevStrategy; deletedVersionIds: string[] }

export function buildInitialContent(input: Partial<StrategyVersionContent>): StrategyVersionContent {
  const merged: StrategyVersionContent = {
    segment: input.segment ?? DEFAULT_VERSION_CONTENT.segment,
    industries: input.industries ?? DEFAULT_VERSION_CONTENT.industries,
    sizeMin: input.sizeMin ?? DEFAULT_VERSION_CONTENT.sizeMin,
    sizeMax: input.sizeMax ?? DEFAULT_VERSION_CONTENT.sizeMax,
    geographies: input.geographies ?? DEFAULT_VERSION_CONTENT.geographies,
    targetSeats: input.targetSeats ?? DEFAULT_VERSION_CONTENT.targetSeats,
    triggers: input.triggers ?? DEFAULT_VERSION_CONTENT.triggers,
    weights: input.weights ?? DEFAULT_VERSION_CONTENT.weights,
    bandThresholds: input.bandThresholds ?? DEFAULT_VERSION_CONTENT.bandThresholds,
    confidenceThreshold: input.confidenceThreshold ?? DEFAULT_VERSION_CONTENT.confidenceThreshold,
  }
  return parseOrThrow(strategyVersionContentSchema, merged)
}

const createStrategyCommand: CommandHandler<Record<string, unknown>, StrategyCreateResult> = {
  id: 'bizdev_playbooks.strategy.create',
  isUndoable: true,
  async execute(rawInput, ctx) {
    const parsed = parseOrThrow(strategyCreateSchema, rawInput)
    const scope = ensureScope(ctx)
    const content = buildInitialContent(parsed)
    const em = resolveEm(ctx).fork()
    const result = await em.transactional(async (tem) => {
      const strategy = tem.create(BizdevStrategy, {
        ...(parsed.id ? { id: parsed.id } : {}),
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
        name: parsed.name,
        description: parsed.description ?? null,
        managerUserId: parsed.managerUserId ?? ctx.auth?.sub ?? null,
        status: 'active',
        currentVersionId: null,
      })
      tem.persist(strategy)
      await tem.flush()
      const draft = tem.create(BizdevStrategyVersion, {
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
        strategyId: strategy.id,
        versionNumber: 1,
        status: 'draft',
        segment: content.segment,
        industries: content.industries,
        sizeMin: content.sizeMin,
        sizeMax: content.sizeMax,
        geographies: content.geographies,
        targetSeats: content.targetSeats,
        triggers: content.triggers,
        weights: content.weights,
        bandThresholds: content.bandThresholds,
        confidenceThreshold: toThresholdColumn(content.confidenceThreshold),
        contentHash: computeContentHash(content),
        changelog: null,
      })
      tem.persist(draft)
      await tem.flush()
      return { strategy, draft }
    })
    await emitEntityChange(ctx, {
      action: 'created',
      entity: result.strategy,
      id: result.strategy.id,
      scope,
      events: strategyCrudEvents,
      indexer: strategyCrudIndexer,
    })
    await emitEntityChange(ctx, {
      action: 'created',
      entity: result.draft,
      id: result.draft.id,
      scope,
      events: strategyVersionCrudEvents,
      indexer: strategyVersionCrudIndexer,
    })
    return result
  },
  captureAfter: (_input, result) => serializeStrategy(result.strategy),
  buildLog: async ({ result }) => {
    const { translate } = await resolveTranslations()
    const after = serializeStrategy(result.strategy)
    return {
      actionLabel: translate('bizdev_playbooks.audit.strategy.create', 'Create strategy'),
      resourceKind: STRATEGY_RESOURCE_KIND,
      resourceId: result.strategy.id,
      tenantId: result.strategy.tenantId,
      organizationId: result.strategy.organizationId,
      snapshotAfter: after,
      payload: { undo: { after } },
    }
  },
  async undo({ logEntry, ctx }) {
    const after = extractUndoPayload<UndoPayload<SerializedStrategy>>(logEntry)?.after ?? undefined
    const id = after?.id ?? logEntry.resourceId
    if (!id) throw new Error('[internal] Missing strategy id for undo')
    const scope = resolveUndoScope(ctx, after)
    const em = resolveEm(ctx).fork()
    const strategy = await loadStrategy(em, scope, id)
    if (!strategy) return
    const versions = await loadVersionsForStrategy(em, scope, id)
    const now = new Date()
    strategy.deletedAt = now
    for (const version of versions) version.deletedAt = now
    await em.flush()
    await emitEntityChange(ctx, {
      action: 'deleted',
      entity: strategy,
      id,
      scope,
      events: strategyCrudEvents,
      indexer: strategyCrudIndexer,
      undo: true,
    })
  },
}

const updateStrategyCommand: CommandHandler<Record<string, unknown>, BizdevStrategy> = {
  id: 'bizdev_playbooks.strategy.update',
  isUndoable: true,
  async prepare(rawInput, ctx) {
    const parsed = parseOrThrow(strategyUpdateSchema, rawInput)
    const scope = ensureScope(ctx)
    const existing = await loadStrategy(resolveEm(ctx).fork(), scope, parsed.id)
    if (!existing) throw notFound('bizdev_playbooks.errors.strategyNotFound')
    await enforcePlaybookOptimisticLock(ctx, existing, STRATEGY_RESOURCE_KIND)
    return { before: serializeStrategy(existing) }
  },
  async execute(rawInput, ctx) {
    const parsed = parseOrThrow(strategyUpdateSchema, rawInput)
    const scope = ensureScope(ctx)
    const em = resolveEm(ctx).fork()
    const strategy = await loadStrategy(em, scope, parsed.id)
    if (!strategy) throw notFound('bizdev_playbooks.errors.strategyNotFound')
    if (parsed.name !== undefined) strategy.name = parsed.name
    if (parsed.description !== undefined) strategy.description = parsed.description ?? null
    if (parsed.managerUserId !== undefined) strategy.managerUserId = parsed.managerUserId ?? null
    await em.flush()
    await emitEntityChange(ctx, {
      action: 'updated',
      entity: strategy,
      id: strategy.id,
      scope,
      events: strategyCrudEvents,
      indexer: strategyCrudIndexer,
    })
    return strategy
  },
  captureAfter: (_input, result) => serializeStrategy(result),
  buildLog: async ({ result, snapshots }) => {
    const { translate } = await resolveTranslations()
    const before = snapshots.before as SerializedStrategy | undefined
    const after = serializeStrategy(result)
    return {
      actionLabel: translate('bizdev_playbooks.audit.strategy.update', 'Update strategy'),
      resourceKind: STRATEGY_RESOURCE_KIND,
      resourceId: result.id,
      tenantId: result.tenantId,
      organizationId: result.organizationId,
      changes: buildChanges(before ?? null, after as unknown as Record<string, unknown>, STRATEGY_CHANGE_KEYS),
      snapshotBefore: before ?? null,
      snapshotAfter: after,
      payload: { undo: { before: before ?? null, after } },
    }
  },
  async undo({ logEntry, ctx }) {
    const before = extractUndoPayload<UndoPayload<SerializedStrategy>>(logEntry)?.before ?? undefined
    if (!before?.id) throw new Error('[internal] Missing strategy snapshot for undo')
    const scope = resolveUndoScope(ctx, before)
    const em = resolveEm(ctx).fork()
    const strategy = await loadStrategy(em, scope, before.id)
    if (!strategy) throw notFound('bizdev_playbooks.errors.strategyNotFound')
    strategy.name = before.name
    strategy.description = before.description
    strategy.managerUserId = before.managerUserId
    await em.flush()
    await emitEntityChange(ctx, {
      action: 'updated',
      entity: strategy,
      id: strategy.id,
      scope,
      events: strategyCrudEvents,
      indexer: strategyCrudIndexer,
      undo: true,
    })
  },
}

const archiveStrategyCommand: CommandHandler<Record<string, unknown>, BizdevStrategy> = {
  id: 'bizdev_playbooks.strategy.archive',
  isUndoable: true,
  async prepare(rawInput, ctx) {
    const parsed = parseOrThrow(strategyArchiveSchema, rawInput)
    const scope = ensureScope(ctx)
    const existing = await loadStrategy(resolveEm(ctx).fork(), scope, parsed.id)
    if (!existing) throw notFound('bizdev_playbooks.errors.strategyNotFound')
    await enforcePlaybookOptimisticLock(ctx, existing, STRATEGY_RESOURCE_KIND)
    return { before: serializeStrategy(existing) }
  },
  async execute(rawInput, ctx) {
    const parsed = parseOrThrow(strategyArchiveSchema, rawInput)
    const scope = ensureScope(ctx)
    const em = resolveEm(ctx).fork()
    const strategy = await loadStrategy(em, scope, parsed.id)
    if (!strategy) throw notFound('bizdev_playbooks.errors.strategyNotFound')
    strategy.status = parsed.archived ? 'archived' : 'active'
    await em.flush()
    await emitEntityChange(ctx, {
      action: 'updated',
      entity: strategy,
      id: strategy.id,
      scope,
      events: strategyCrudEvents,
      indexer: strategyCrudIndexer,
    })
    return strategy
  },
  captureAfter: (_input, result) => serializeStrategy(result),
  buildLog: async ({ result, snapshots }) => {
    const { translate } = await resolveTranslations()
    const before = snapshots.before as SerializedStrategy | undefined
    const after = serializeStrategy(result)
    return {
      actionLabel: translate('bizdev_playbooks.audit.strategy.archive', 'Archive strategy'),
      resourceKind: STRATEGY_RESOURCE_KIND,
      resourceId: result.id,
      tenantId: result.tenantId,
      organizationId: result.organizationId,
      changes: { status: { from: before?.status ?? null, to: after.status } },
      snapshotBefore: before ?? null,
      snapshotAfter: after,
      payload: { undo: { before: before ?? null, after } },
    }
  },
  async undo({ logEntry, ctx }) {
    const before = extractUndoPayload<UndoPayload<SerializedStrategy>>(logEntry)?.before ?? undefined
    if (!before?.id) throw new Error('[internal] Missing strategy snapshot for undo')
    const scope = resolveUndoScope(ctx, before)
    const em = resolveEm(ctx).fork()
    const strategy = await loadStrategy(em, scope, before.id)
    if (!strategy) throw notFound('bizdev_playbooks.errors.strategyNotFound')
    strategy.status = before.status
    await em.flush()
    await emitEntityChange(ctx, {
      action: 'updated',
      entity: strategy,
      id: strategy.id,
      scope,
      events: strategyCrudEvents,
      indexer: strategyCrudIndexer,
      undo: true,
    })
  },
}

const deleteStrategyCommand: CommandHandler<{ body?: Record<string, unknown>; query?: Record<string, unknown> }, StrategyDeleteResult> = {
  id: 'bizdev_playbooks.strategy.delete',
  isUndoable: true,
  async prepare(input, ctx) {
    const id = requireId(input, 'bizdev_playbooks.errors.idRequired')
    const scope = ensureScope(ctx)
    const existing = await loadStrategy(resolveEm(ctx).fork(), scope, id)
    if (!existing) return {}
    await enforcePlaybookOptimisticLock(ctx, existing, STRATEGY_RESOURCE_KIND)
    return { before: serializeStrategy(existing) }
  },
  async execute(input, ctx) {
    const id = requireId(input, 'bizdev_playbooks.errors.idRequired')
    const scope = ensureScope(ctx)
    const em = resolveEm(ctx).fork()
    const strategy = await loadStrategy(em, scope, id)
    if (!strategy) throw notFound('bizdev_playbooks.errors.strategyNotFound')
    const versions = await loadVersionsForStrategy(em, scope, id)
    const now = new Date()
    strategy.deletedAt = now
    for (const version of versions) version.deletedAt = now
    await em.flush()
    await emitEntityChange(ctx, {
      action: 'deleted',
      entity: strategy,
      id,
      scope,
      events: strategyCrudEvents,
      indexer: strategyCrudIndexer,
    })
    return { strategy, deletedVersionIds: versions.map((version) => version.id) }
  },
  buildLog: async ({ input, result, snapshots }) => {
    const { translate } = await resolveTranslations()
    const before = snapshots.before as SerializedStrategy | undefined
    const snapshot: StrategyDeleteSnapshot | null = before
      ? { ...before, deletedVersionIds: result.deletedVersionIds }
      : null
    return {
      actionLabel: translate('bizdev_playbooks.audit.strategy.delete', 'Delete strategy'),
      resourceKind: STRATEGY_RESOURCE_KIND,
      resourceId: requireId(input, 'bizdev_playbooks.errors.idRequired'),
      tenantId: before?.tenantId ?? null,
      organizationId: before?.organizationId ?? null,
      snapshotBefore: before ?? null,
      payload: { undo: { before: snapshot } },
    }
  },
  async undo({ logEntry, ctx }) {
    const payload = extractUndoPayload<UndoPayload<StrategyDeleteSnapshot>>(logEntry)
    const before = payload?.before ?? undefined
    if (!before?.id) throw new Error('[internal] Missing strategy snapshot for undo')
    const scope = resolveUndoScope(ctx, before)
    const em = resolveEm(ctx).fork()
    const strategy = await findOneWithDecryption(
      em,
      BizdevStrategy,
      { id: before.id, tenantId: scope.tenantId, organizationId: scope.organizationId },
      {},
      scope,
    )
    if (!strategy) throw notFound('bizdev_playbooks.errors.strategyNotFound')
    strategy.deletedAt = null
    const versionIds = before.deletedVersionIds ?? []
    if (versionIds.length) {
      const versions = await findWithDecryption(
        em,
        BizdevStrategyVersion,
        { id: { $in: versionIds }, strategyId: before.id, tenantId: scope.tenantId, organizationId: scope.organizationId },
        {},
        scope,
      )
      for (const version of versions) version.deletedAt = null
    }
    await em.flush()
    await emitEntityChange(ctx, {
      action: 'updated',
      entity: strategy,
      id: strategy.id,
      scope,
      events: strategyCrudEvents,
      indexer: strategyCrudIndexer,
      undo: true,
    })
  },
}

registerCommand(createStrategyCommand)
registerCommand(updateStrategyCommand)
registerCommand(archiveStrategyCommand)
registerCommand(deleteStrategyCommand)
