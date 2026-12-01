import type { CommandHandler, CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { registerCommand } from '@open-mercato/shared/lib/commands'
import { buildChanges } from '@open-mercato/shared/lib/commands/helpers'
import { extractUndoPayload, type UndoPayload } from '@open-mercato/shared/lib/commands/undo'
import { CrudHttpError, notFound } from '@open-mercato/shared/lib/crud/errors'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { BizdevStrategy, BizdevStrategyVersion } from '../data/entities'
import {
  DEFAULT_VERSION_CONTENT,
  publishableVersionContentSchema,
  strategyVersionContentSchema,
  strategyVersionCreateDraftSchema,
  strategyVersionPublishSchema,
  strategyVersionUpdateSchema,
  type StrategyVersionContent,
} from '../data/validators'
import { computeContentHash } from '../lib/canonicalHash'
import {
  loadDraftVersion,
  loadPublishedVersion,
  loadStrategy,
  loadVersion,
  loadVersionsForStrategy,
  nextVersionNumber,
  type PlaybookScope,
} from '../lib/repository'
import {
  serializeVersion,
  toThresholdColumn,
  toThresholdNumber,
  type SerializedStrategyVersion,
} from '../lib/serialization'
import { VERSION_CONTENT_FIELDS, diffVersionContent, normalizeVersionContent } from '../lib/versionContent'
import { emitBizdevPlaybooksEvent } from '../events'
import {
  STRATEGY_VERSION_RESOURCE_KIND,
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

const VERSION_CHANGE_KEYS = [...VERSION_CONTENT_FIELDS, 'changelog', 'status']

export type PublishVersionResult = {
  version: BizdevStrategyVersion
  strategy: BizdevStrategy
  previousVersionId: string | null
  changedFields: string[]
}

type PublishUndoSnapshot = {
  versionId: string
  strategyId: string
  previousVersionId: string | null
  previousCurrentVersionId: string | null
  previousChangelog: string | null
  tenantId: string
  organizationId: string
}

export function versionContentOf(version: BizdevStrategyVersion): StrategyVersionContent {
  return normalizeVersionContent({
    segment: version.segment,
    industries: version.industries,
    sizeMin: version.sizeMin ?? null,
    sizeMax: version.sizeMax ?? null,
    geographies: version.geographies,
    targetSeats: version.targetSeats,
    triggers: version.triggers,
    weights: version.weights,
    bandThresholds: version.bandThresholds,
    confidenceThreshold: version.confidenceThreshold,
  })
}

function applyContent(version: BizdevStrategyVersion, content: StrategyVersionContent): void {
  version.segment = content.segment
  version.industries = [...content.industries]
  version.sizeMin = content.sizeMin
  version.sizeMax = content.sizeMax
  version.geographies = [...content.geographies]
  version.targetSeats = content.targetSeats.map((seat) => ({ ...seat }))
  version.triggers = content.triggers.map((trigger) => ({ ...trigger }))
  version.weights = { ...content.weights }
  version.bandThresholds = { ...content.bandThresholds }
  version.confidenceThreshold = toThresholdColumn(content.confidenceThreshold)
  version.contentHash = computeContentHash(content)
}

function snapshotContent(snapshot: SerializedStrategyVersion): StrategyVersionContent {
  return normalizeVersionContent({ ...snapshot, confidenceThreshold: toThresholdNumber(snapshot.confidenceThreshold) })
}

async function emitVersion(
  ctx: CommandRuntimeContext,
  version: BizdevStrategyVersion,
  scope: PlaybookScope,
  action: 'created' | 'updated' | 'deleted',
  undo = false,
): Promise<void> {
  await emitEntityChange(ctx, {
    action,
    entity: version,
    id: version.id,
    scope,
    events: strategyVersionCrudEvents,
    indexer: strategyVersionCrudIndexer,
    undo,
  })
}

async function emitStrategy(ctx: CommandRuntimeContext, strategy: BizdevStrategy, scope: PlaybookScope, undo = false): Promise<void> {
  await emitEntityChange(ctx, {
    action: 'updated',
    entity: strategy,
    id: strategy.id,
    scope,
    events: strategyCrudEvents,
    indexer: strategyCrudIndexer,
    undo,
  })
}

const createDraftCommand: CommandHandler<Record<string, unknown>, BizdevStrategyVersion> = {
  id: 'bizdev_playbooks.strategy_version.create_draft',
  isUndoable: true,
  async execute(rawInput, ctx) {
    const parsed = parseOrThrow(strategyVersionCreateDraftSchema, rawInput)
    const scope = ensureScope(ctx)
    const em = resolveEm(ctx).fork()
    const draft = await em.transactional(async (tem) => {
      const strategy = await loadStrategy(tem, scope, parsed.strategyId)
      if (!strategy) throw notFound('bizdev_playbooks.errors.strategyNotFound')
      const existingDraft = await loadDraftVersion(tem, scope, strategy.id)
      if (existingDraft) {
        throw new CrudHttpError(409, {
          error: 'bizdev_playbooks.errors.draftExists',
          code: 'draft_exists',
          draftId: existingDraft.id,
        })
      }
      const source = strategy.currentVersionId ? await loadVersion(tem, scope, strategy.currentVersionId) : null
      const fallback = source ?? (await loadVersionsForStrategy(tem, scope, strategy.id))[0] ?? null
      const content = fallback ? versionContentOf(fallback) : DEFAULT_VERSION_CONTENT
      const versionNumber = await nextVersionNumber(tem, scope, strategy.id)
      const created = tem.create(BizdevStrategyVersion, {
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
        strategyId: strategy.id,
        versionNumber,
        status: 'draft',
        segment: content.segment,
        industries: [...content.industries],
        sizeMin: content.sizeMin,
        sizeMax: content.sizeMax,
        geographies: [...content.geographies],
        targetSeats: content.targetSeats.map((seat) => ({ ...seat })),
        triggers: content.triggers.map((trigger) => ({ ...trigger })),
        weights: { ...content.weights },
        bandThresholds: { ...content.bandThresholds },
        confidenceThreshold: toThresholdColumn(content.confidenceThreshold),
        contentHash: computeContentHash(content),
        changelog: null,
      })
      tem.persist(created)
      await tem.flush()
      return created
    })
    await emitVersion(ctx, draft, scope, 'created')
    return draft
  },
  captureAfter: (_input, result) => serializeVersion(result),
  buildLog: async ({ result }) => {
    const { translate } = await resolveTranslations()
    const after = serializeVersion(result)
    return {
      actionLabel: translate('bizdev_playbooks.audit.version.createDraft', 'Create strategy draft version'),
      resourceKind: STRATEGY_VERSION_RESOURCE_KIND,
      resourceId: result.id,
      tenantId: result.tenantId,
      organizationId: result.organizationId,
      parentResourceKind: 'bizdev_playbooks.strategy',
      parentResourceId: result.strategyId,
      snapshotAfter: after,
      payload: { undo: { after } },
    }
  },
  async undo({ logEntry, ctx }) {
    const after = extractUndoPayload<UndoPayload<SerializedStrategyVersion>>(logEntry)?.after ?? undefined
    if (!after?.id) throw new Error('[internal] Missing version snapshot for undo')
    const scope = resolveUndoScope(ctx, after)
    const em = resolveEm(ctx).fork()
    const version = await loadVersion(em, scope, after.id)
    if (!version) return
    if (version.status !== 'draft') {
      throw new CrudHttpError(409, { error: 'bizdev_playbooks.errors.undoVersionPublished', code: 'version_not_draft' })
    }
    version.deletedAt = new Date()
    await em.flush()
    await emitVersion(ctx, version, scope, 'deleted', true)
  },
}

const updateVersionCommand: CommandHandler<Record<string, unknown>, BizdevStrategyVersion> = {
  id: 'bizdev_playbooks.strategy_version.update',
  isUndoable: true,
  async prepare(rawInput, ctx) {
    const parsed = parseOrThrow(strategyVersionUpdateSchema, rawInput)
    const scope = ensureScope(ctx)
    const existing = await loadVersion(resolveEm(ctx).fork(), scope, parsed.id)
    if (!existing) throw notFound('bizdev_playbooks.errors.versionNotFound')
    await enforcePlaybookOptimisticLock(ctx, existing, STRATEGY_VERSION_RESOURCE_KIND)
    return { before: serializeVersion(existing) }
  },
  async execute(rawInput, ctx) {
    const parsed = parseOrThrow(strategyVersionUpdateSchema, rawInput)
    const scope = ensureScope(ctx)
    const em = resolveEm(ctx).fork()
    const version = await loadVersion(em, scope, parsed.id)
    if (!version) throw notFound('bizdev_playbooks.errors.versionNotFound')
    if (version.status !== 'draft') {
      throw new CrudHttpError(409, { error: 'bizdev_playbooks.errors.versionNotDraft', code: 'version_not_draft' })
    }
    const current = versionContentOf(version)
    const merged = parseOrThrow(strategyVersionContentSchema, {
      segment: parsed.segment ?? current.segment,
      industries: parsed.industries ?? current.industries,
      sizeMin: parsed.sizeMin !== undefined ? parsed.sizeMin : current.sizeMin,
      sizeMax: parsed.sizeMax !== undefined ? parsed.sizeMax : current.sizeMax,
      geographies: parsed.geographies ?? current.geographies,
      targetSeats: parsed.targetSeats ?? current.targetSeats,
      triggers: parsed.triggers ?? current.triggers,
      weights: parsed.weights ?? current.weights,
      bandThresholds: parsed.bandThresholds ?? current.bandThresholds,
      confidenceThreshold: parsed.confidenceThreshold ?? current.confidenceThreshold,
    })
    applyContent(version, normalizeVersionContent(merged))
    if (parsed.changelog !== undefined) version.changelog = parsed.changelog ?? null
    await em.flush()
    await emitVersion(ctx, version, scope, 'updated')
    return version
  },
  captureAfter: (_input, result) => serializeVersion(result),
  buildLog: async ({ result, snapshots }) => {
    const { translate } = await resolveTranslations()
    const before = snapshots.before as SerializedStrategyVersion | undefined
    const after = serializeVersion(result)
    return {
      actionLabel: translate('bizdev_playbooks.audit.version.update', 'Update strategy draft version'),
      resourceKind: STRATEGY_VERSION_RESOURCE_KIND,
      resourceId: result.id,
      tenantId: result.tenantId,
      organizationId: result.organizationId,
      parentResourceKind: 'bizdev_playbooks.strategy',
      parentResourceId: result.strategyId,
      changes: buildChanges(before ?? null, after as unknown as Record<string, unknown>, VERSION_CHANGE_KEYS),
      snapshotBefore: before ?? null,
      snapshotAfter: after,
      payload: { undo: { before: before ?? null, after } },
    }
  },
  async undo({ logEntry, ctx }) {
    const before = extractUndoPayload<UndoPayload<SerializedStrategyVersion>>(logEntry)?.before ?? undefined
    if (!before?.id) throw new Error('[internal] Missing version snapshot for undo')
    const scope = resolveUndoScope(ctx, before)
    const em = resolveEm(ctx).fork()
    const version = await loadVersion(em, scope, before.id)
    if (!version) throw notFound('bizdev_playbooks.errors.versionNotFound')
    if (version.status !== 'draft') {
      throw new CrudHttpError(409, { error: 'bizdev_playbooks.errors.undoVersionPublished', code: 'version_not_draft' })
    }
    applyContent(version, snapshotContent(before))
    version.changelog = before.changelog
    await em.flush()
    await emitVersion(ctx, version, scope, 'updated', true)
  },
}

const publishVersionCommand: CommandHandler<Record<string, unknown>, PublishVersionResult> = {
  id: 'bizdev_playbooks.strategy_version.publish',
  isUndoable: true,
  async prepare(rawInput, ctx) {
    const parsed = parseOrThrow(strategyVersionPublishSchema, rawInput)
    const scope = ensureScope(ctx)
    const existing = await loadVersion(resolveEm(ctx).fork(), scope, parsed.id)
    if (!existing) throw notFound('bizdev_playbooks.errors.versionNotFound')
    await enforcePlaybookOptimisticLock(ctx, existing, STRATEGY_VERSION_RESOURCE_KIND)
    return { before: serializeVersion(existing) }
  },
  async execute(rawInput, ctx) {
    const parsed = parseOrThrow(strategyVersionPublishSchema, rawInput)
    const scope = ensureScope(ctx)
    const userId = ctx.auth?.sub ?? null
    const em = resolveEm(ctx).fork()
    const result = await em.transactional(async (tem) => {
      const version = await loadVersion(tem, scope, parsed.id)
      if (!version) throw notFound('bizdev_playbooks.errors.versionNotFound')
      if (version.status !== 'draft') {
        throw new CrudHttpError(409, { error: 'bizdev_playbooks.errors.versionNotDraft', code: 'version_not_draft' })
      }
      const strategy = await loadStrategy(tem, scope, version.strategyId)
      if (!strategy) throw notFound('bizdev_playbooks.errors.strategyNotFound')
      const content = parseOrThrow(publishableVersionContentSchema, versionContentOf(version))
      const contentHash = computeContentHash(content)
      const previous = await loadPublishedVersion(tem, scope, strategy.id)
      if (previous && computeContentHash(versionContentOf(previous)) === contentHash) {
        throw new CrudHttpError(409, { error: 'bizdev_playbooks.errors.noChanges', code: 'no_changes' })
      }
      const changedFields = diffVersionContent(previous ? versionContentOf(previous) : null, content)
      if (previous) {
        previous.status = 'superseded'
        await tem.flush()
      }
      version.status = 'published'
      version.contentHash = contentHash
      version.publishedAt = new Date()
      version.publishedByUserId = userId
      if (parsed.changelog !== undefined) version.changelog = parsed.changelog ?? null
      strategy.currentVersionId = version.id
      await tem.flush()
      return { version, strategy, previous, changedFields }
    })
    if (result.previous) await emitVersion(ctx, result.previous, scope, 'updated')
    await emitVersion(ctx, result.version, scope, 'updated')
    await emitStrategy(ctx, result.strategy, scope)
    await emitBizdevPlaybooksEvent(
      'bizdev_playbooks.strategy_version.published',
      {
        strategyId: result.strategy.id,
        versionId: result.version.id,
        versionNumber: result.version.versionNumber,
        previousVersionId: result.previous?.id ?? null,
        changedFields: result.changedFields,
        publishedByUserId: userId,
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
      },
      { persistent: true, tenantId: scope.tenantId, organizationId: scope.organizationId },
    )
    return {
      version: result.version,
      strategy: result.strategy,
      previousVersionId: result.previous?.id ?? null,
      changedFields: result.changedFields,
    }
  },
  buildLog: async ({ result, snapshots }) => {
    const { translate } = await resolveTranslations()
    const before = snapshots.before as SerializedStrategyVersion | undefined
    const undoSnapshot: PublishUndoSnapshot = {
      versionId: result.version.id,
      strategyId: result.strategy.id,
      previousVersionId: result.previousVersionId,
      previousCurrentVersionId: result.previousVersionId,
      previousChangelog: before?.changelog ?? null,
      tenantId: result.version.tenantId,
      organizationId: result.version.organizationId,
    }
    return {
      actionLabel: translate('bizdev_playbooks.audit.version.publish', 'Publish strategy version'),
      resourceKind: STRATEGY_VERSION_RESOURCE_KIND,
      resourceId: result.version.id,
      tenantId: result.version.tenantId,
      organizationId: result.version.organizationId,
      parentResourceKind: 'bizdev_playbooks.strategy',
      parentResourceId: result.strategy.id,
      changes: {
        status: { from: before?.status ?? 'draft', to: 'published' },
        changedFields: { from: null, to: result.changedFields },
      },
      snapshotBefore: before ?? null,
      snapshotAfter: serializeVersion(result.version),
      payload: { undo: { before: undoSnapshot } },
    }
  },
  async undo({ logEntry, ctx }) {
    const snapshot = extractUndoPayload<UndoPayload<PublishUndoSnapshot>>(logEntry)?.before ?? undefined
    if (!snapshot?.versionId) throw new Error('[internal] Missing publish snapshot for undo')
    const scope = resolveUndoScope(ctx, snapshot)
    const em = resolveEm(ctx).fork()
    const outcome = await em.transactional(async (tem) => {
      const version = await loadVersion(tem, scope, snapshot.versionId)
      if (!version) throw notFound('bizdev_playbooks.errors.versionNotFound')
      if (version.status !== 'published') {
        throw new CrudHttpError(409, { error: 'bizdev_playbooks.errors.undoPublishStale', code: 'publish_undo_stale' })
      }
      const strategy = await loadStrategy(tem, scope, snapshot.strategyId)
      if (!strategy) throw notFound('bizdev_playbooks.errors.strategyNotFound')
      const newerDraft = await loadDraftVersion(tem, scope, strategy.id)
      if (newerDraft) {
        throw new CrudHttpError(409, { error: 'bizdev_playbooks.errors.undoPublishDraftExists', code: 'draft_exists' })
      }
      version.status = 'draft'
      version.publishedAt = null
      version.publishedByUserId = null
      version.changelog = snapshot.previousChangelog
      await tem.flush()
      const previous = snapshot.previousVersionId ? await loadVersion(tem, scope, snapshot.previousVersionId) : null
      if (previous) {
        previous.status = 'published'
        await tem.flush()
      }
      strategy.currentVersionId = snapshot.previousCurrentVersionId
      await tem.flush()
      return { version, previous, strategy }
    })
    await emitVersion(ctx, outcome.version, scope, 'updated', true)
    if (outcome.previous) await emitVersion(ctx, outcome.previous, scope, 'updated', true)
    await emitStrategy(ctx, outcome.strategy, scope, true)
  },
}

registerCommand(createDraftCommand)
registerCommand(updateVersionCommand)
registerCommand(publishVersionCommand)
