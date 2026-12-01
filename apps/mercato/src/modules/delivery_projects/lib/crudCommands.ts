import { randomUUID } from 'node:crypto'
import type { EntityManager, EntityName, FilterQuery, RequiredEntityData } from '@mikro-orm/postgresql'
import type { z } from 'zod'
import type { CommandHandler, CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { withAtomicFlush } from '@open-mercato/shared/lib/commands/flush'
import { extractUndoPayload, type UndoPayload } from '@open-mercato/shared/lib/commands/undo'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import type { CrudEventsConfig, CrudIndexerConfig } from '@open-mercato/shared/lib/crud/types'
import { findOneWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { isUniqueViolation } from '@open-mercato/shared/lib/db/pg-errors'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import {
  emitDeliveryCrud,
  enforceOptimisticLock,
  forkEm,
  parseCommandInput,
  readDeleteId,
  resolveScope,
  resolveUndoScope,
  type ScopedRecord,
} from '../commands/shared'
import { idSchema } from '../data/validators'
import type { DeliveryScope } from './runtime'

export type CommandEnv = {
  em: EntityManager
  scope: DeliveryScope
  ctx: CommandRuntimeContext
}

type SnapshotBase = { id: string; tenantId: string; organizationId: string }

export type CrudCommandSpec<
  TEntity extends ScopedRecord,
  TSnapshot extends SnapshotBase,
  TCreate,
  TUpdate extends { id: string },
> = {
  baseId: string
  entityClass: EntityName<TEntity>
  resourceKind: string
  events: CrudEventsConfig<TEntity>
  indexer: CrudIndexerConfig<TEntity>
  createSchema: z.ZodType<TCreate>
  updateSchema: z.ZodType<TUpdate>
  notFoundError: string
  conflictError?: string
  serialize: (entity: TEntity) => TSnapshot
  applySnapshot: (entity: TEntity, snapshot: TSnapshot) => void
  buildCreateData: (input: TCreate, env: CommandEnv) => Promise<Record<string, unknown>> | Record<string, unknown>
  validateUpdate?: (entity: TEntity, input: TUpdate, env: CommandEnv) => Promise<void>
  applyUpdate: (entity: TEntity, input: TUpdate, env: CommandEnv) => void
  afterWrite?: (entity: TEntity, env: CommandEnv) => Promise<void>
  audit: {
    create: [string, string]
    update: [string, string]
    delete: [string, string]
  }
}

export type CrudCommandResult = { id: string }

export function createCrudCommands<
  TEntity extends ScopedRecord,
  TSnapshot extends SnapshotBase,
  TCreate,
  TUpdate extends { id: string },
>(spec: CrudCommandSpec<TEntity, TSnapshot, TCreate, TUpdate>) {
  type Undo = UndoPayload<TSnapshot>

  async function findRecord(em: EntityManager, id: string, scope: DeliveryScope, includeDeleted = false): Promise<TEntity | null> {
    const where: Record<string, unknown> = { id, tenantId: scope.tenantId, organizationId: scope.organizationId }
    if (!includeDeleted) where.deletedAt = null
    return findOneWithDecryption(em, spec.entityClass, where as FilterQuery<TEntity>, {}, scope)
  }

  async function requireRecord(em: EntityManager, id: string, scope: DeliveryScope): Promise<TEntity> {
    const record = await findRecord(em, id, scope)
    if (!record) throw new CrudHttpError(404, { error: spec.notFoundError })
    return record
  }

  async function loadSnapshot(ctx: CommandRuntimeContext, id: string, hints?: unknown): Promise<TSnapshot | null> {
    const scope = resolveScope(ctx, hints)
    const record = await findRecord(forkEm(ctx), id, scope)
    return record ? spec.serialize(record) : null
  }

  async function buildLog(label: [string, string], resourceId: string, snapshots: { before?: unknown; after?: unknown }) {
    const { translate } = await resolveTranslations()
    const before = (snapshots.before as TSnapshot | null | undefined) ?? null
    const after = (snapshots.after as TSnapshot | null | undefined) ?? null
    return {
      actionLabel: translate(label[0], label[1]),
      resourceKind: spec.resourceKind,
      resourceId,
      tenantId: after?.tenantId ?? before?.tenantId ?? null,
      organizationId: after?.organizationId ?? before?.organizationId ?? null,
      snapshotBefore: before,
      snapshotAfter: after,
      payload: { undo: { before, after } satisfies Undo },
    }
  }

  async function guardUnique(run: () => Promise<void>): Promise<void> {
    try {
      await run()
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new CrudHttpError(409, { error: spec.conflictError ?? 'delivery_projects.errors.duplicate' })
      }
      throw err
    }
  }

  async function emit(ctx: CommandRuntimeContext, action: 'created' | 'updated' | 'deleted', entity: TEntity, undo = false) {
    await emitDeliveryCrud(ctx, {
      action,
      entity,
      events: spec.events,
      indexer: spec.indexer,
      resourceKind: spec.resourceKind,
      undo,
    })
  }

  const create: CommandHandler<TCreate, CrudCommandResult> = {
    id: `${spec.baseId}.create`,
    isUndoable: true,
    async execute(rawInput, ctx) {
      const input = parseCommandInput(spec.createSchema, rawInput)
      const scope = resolveScope(ctx, rawInput)
      const em = forkEm(ctx)
      const env: CommandEnv = { em, scope, ctx }
      const data = await spec.buildCreateData(input, env)
      const explicitId = (input as { id?: unknown }).id
      const id = typeof explicitId === 'string' && explicitId ? explicitId : randomUUID()
      let entity!: TEntity
      await guardUnique(() => withAtomicFlush(em, [
        () => {
          entity = em.create(spec.entityClass, {
            ...data,
            id,
            tenantId: scope.tenantId,
            organizationId: scope.organizationId,
          } as unknown as RequiredEntityData<TEntity>)
          em.persist(entity)
        },
        async () => {
          if (spec.afterWrite) await spec.afterWrite(entity, env)
        },
      ], { transaction: true, label: `${spec.baseId}.create` }))
      await emit(ctx, 'created', entity)
      return { id: entity.id }
    },
    captureAfter: async (rawInput, result, ctx) => loadSnapshot(ctx, result.id, rawInput),
    buildLog: async ({ result, snapshots }) => buildLog(spec.audit.create, result.id, snapshots),
    undo: async ({ logEntry, ctx }) => {
      const after = extractUndoPayload<Undo>(logEntry)?.after
      if (!after) return
      const scope = resolveUndoScope(ctx, after)
      const em = forkEm(ctx)
      const entity = await findRecord(em, after.id, scope)
      if (!entity) return
      await withAtomicFlush(em, [() => { entity.deletedAt = new Date() }], { transaction: true, label: `${spec.baseId}.create.undo` })
      await emit(ctx, 'deleted', entity, true)
    },
  }

  const update: CommandHandler<TUpdate, CrudCommandResult> = {
    id: `${spec.baseId}.update`,
    isUndoable: true,
    prepare: async (rawInput, ctx) => {
      const input = parseCommandInput(spec.updateSchema, rawInput)
      return { before: await loadSnapshot(ctx, input.id, rawInput) }
    },
    async execute(rawInput, ctx) {
      const input = parseCommandInput(spec.updateSchema, rawInput)
      const scope = resolveScope(ctx, rawInput)
      const em = forkEm(ctx)
      const env: CommandEnv = { em, scope, ctx }
      const entity = await requireRecord(em, input.id, scope)
      await enforceOptimisticLock(ctx, entity, spec.resourceKind)
      if (spec.validateUpdate) await spec.validateUpdate(entity, input, env)
      await guardUnique(() => withAtomicFlush(em, [
        () => {
          spec.applyUpdate(entity, input, env)
          entity.updatedAt = new Date()
        },
        async () => {
          if (spec.afterWrite) await spec.afterWrite(entity, env)
        },
      ], { transaction: true, label: `${spec.baseId}.update` }))
      await emit(ctx, 'updated', entity)
      return { id: entity.id }
    },
    captureAfter: async (rawInput, result, ctx) => loadSnapshot(ctx, result.id, rawInput),
    buildLog: async ({ result, snapshots }) => buildLog(spec.audit.update, result.id, snapshots),
    undo: async ({ logEntry, ctx }) => {
      const before = extractUndoPayload<Undo>(logEntry)?.before
      if (!before) return
      const scope = resolveUndoScope(ctx, before)
      const em = forkEm(ctx)
      const entity = await requireRecord(em, before.id, scope)
      await withAtomicFlush(em, [
        () => {
          spec.applySnapshot(entity, before)
          entity.updatedAt = new Date()
        },
      ], { transaction: true, label: `${spec.baseId}.update.undo` })
      await emit(ctx, 'updated', entity, true)
    },
  }

  const remove: CommandHandler<Record<string, unknown>, CrudCommandResult> = {
    id: `${spec.baseId}.delete`,
    isUndoable: true,
    prepare: async (rawInput, ctx) => {
      const { id } = parseCommandInput(idSchema, { id: readDeleteId(rawInput) })
      return { before: await loadSnapshot(ctx, id, rawInput) }
    },
    async execute(rawInput, ctx) {
      const { id } = parseCommandInput(idSchema, { id: readDeleteId(rawInput) })
      const scope = resolveScope(ctx, rawInput)
      const em = forkEm(ctx)
      const entity = await requireRecord(em, id, scope)
      await enforceOptimisticLock(ctx, entity, spec.resourceKind)
      await withAtomicFlush(em, [() => { entity.deletedAt = new Date() }], { transaction: true, label: `${spec.baseId}.delete` })
      await emit(ctx, 'deleted', entity)
      return { id: entity.id }
    },
    buildLog: async ({ result, snapshots }) => buildLog(spec.audit.delete, result.id, snapshots),
    undo: async ({ logEntry, ctx }) => {
      const before = extractUndoPayload<Undo>(logEntry)?.before
      if (!before) return
      const scope = resolveUndoScope(ctx, before)
      const em = forkEm(ctx)
      const entity = await findRecord(em, before.id, scope, true)
      if (!entity) return
      await guardUnique(() => withAtomicFlush(em, [
        () => {
          entity.deletedAt = null
          spec.applySnapshot(entity, before)
          entity.updatedAt = new Date()
        },
      ], { transaction: true, label: `${spec.baseId}.delete.undo` }))
      await emit(ctx, 'created', entity, true)
    },
  }

  return { create, update, remove, findRecord, requireRecord }
}
