import type { FilterQuery } from '@mikro-orm/postgresql'
import { registerCommand, type CommandHandler, type CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { emitCrudSideEffects, emitCrudUndoSideEffects } from '@open-mercato/shared/lib/commands/helpers'
import { withAtomicFlush } from '@open-mercato/shared/lib/commands/flush'
import { extractUndoPayload, type UndoPayload } from '@open-mercato/shared/lib/commands/undo'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import type { DataEngine } from '@open-mercato/shared/lib/data/engine'
import { findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { Prospect, ProspectTeamConnection } from '../data/entities'
import {
  PROSPECT_CONNECTION_RESOURCE_KIND,
  PROSPECT_TEAM_CONNECTION_ENTITY_ID,
  RESCORE_BATCH_SIZE,
  type ConnectionStrength,
} from '../data/constants'
import {
  connectionCreateSchema,
  connectionDeleteSchema,
  connectionStrengthSchema,
  connectionsImportSchema,
  type ConnectionCreateInput,
  type ConnectionDeleteInput,
  type ConnectionStrengthInput,
} from '../data/validators'
import { emitProspectsEvent } from '../events'
import { buildPersonIndex, matchConnection, nameCompanyKey, profileUrlKey } from '../lib/connectionMatcher'
import { loadMatchablePeople } from '../lib/crm'
import { parseLinkedInConnectionsCsv } from '../lib/csv'
import { rescoreAfterWrite } from '../lib/inlineRescore'
import {
  actorUserId,
  enforceProspectsOptimisticLock,
  forkEm,
  invalidateProspectsCache,
  parseCommandInput,
  requireConnection,
  resolveScope,
  resolveUndoScope,
  type ProspectsScope,
} from './shared'

export type ConnectionSnapshot = {
  id: string
  tenantId: string
  organizationId: string
  userId: string
  customerPersonId: string | null
  strength: ConnectionStrength
  deleted: boolean
}

export type ConnectionsImportResult = {
  imported: number
  updated: number
  skipped: number
  matched: number
  skippedLines: Array<{ line: number; errors: Record<string, string> }>
}

function serializeConnection(connection: ProspectTeamConnection): ConnectionSnapshot {
  return {
    id: connection.id,
    tenantId: connection.tenantId,
    organizationId: connection.organizationId,
    userId: connection.userId,
    customerPersonId: connection.customerPersonId ?? null,
    strength: connection.strength,
    deleted: Boolean(connection.deletedAt),
  }
}

function requireActor(ctx: CommandRuntimeContext): string {
  const actor = actorUserId(ctx)
  if (!actor) throw new CrudHttpError(401, { error: 'prospects.errors.unauthorized' })
  return actor
}

async function emitConnectionSideEffects(
  ctx: CommandRuntimeContext,
  connection: ProspectTeamConnection,
  action: 'created' | 'updated' | 'deleted',
  undo: boolean,
): Promise<void> {
  const dataEngine = ctx.container.resolve('dataEngine') as DataEngine
  const identifiers = { id: connection.id, tenantId: connection.tenantId, organizationId: connection.organizationId }
  const emit = undo ? emitCrudUndoSideEffects : emitCrudSideEffects
  await emit({ dataEngine, action, entity: connection, identifiers, indexer: { entityType: PROSPECT_TEAM_CONNECTION_ENTITY_ID } })
  await invalidateProspectsCache(ctx, PROSPECT_CONNECTION_RESOURCE_KIND, identifiers, `prospects.connection.${action}`)
}

async function rescorePeople(ctx: CommandRuntimeContext, scope: ProspectsScope, personIds: string[]): Promise<void> {
  const unique = Array.from(new Set(personIds))
  if (unique.length === 0) return
  const prospects = await findWithDecryption(
    forkEm(ctx),
    Prospect,
    {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      customerPersonId: { $in: unique },
      deletedAt: null,
    } as FilterQuery<Prospect>,
    {},
    scope,
  )
  const ids = prospects.map((prospect) => prospect.id)
  for (let offset = 0; offset < ids.length; offset += RESCORE_BATCH_SIZE) {
    await rescoreAfterWrite(ctx, scope, { prospectIds: ids.slice(offset, offset + RESCORE_BATCH_SIZE) })
  }
}

const importConnectionsCommand: CommandHandler<{ content: string }, ConnectionsImportResult> = {
  id: 'prospects.connections.import',
  isUndoable: false,
  async execute(rawInput, ctx) {
    const input = parseCommandInput(connectionsImportSchema, rawInput)
    const scope = resolveScope(ctx, rawInput)
    const userId = requireActor(ctx)
    const parsed = parseLinkedInConnectionsCsv(input.content)
    if (!parsed.ok) {
      throw new CrudHttpError(422, {
        error: `prospects.connections.errors.${parsed.error === 'too_many_rows' ? 'tooManyRows' : 'missingHeader'}`,
        code: parsed.error,
        ...(parsed.limit ? { limit: parsed.limit, count: parsed.count } : {}),
      })
    }
    const em = forkEm(ctx)
    const existing = await findWithDecryption(
      em,
      ProspectTeamConnection,
      { tenantId: scope.tenantId, organizationId: scope.organizationId, userId, deletedAt: null } as FilterQuery<ProspectTeamConnection>,
      {},
      scope,
    )
    const byUrl = new Map<string, ProspectTeamConnection>()
    const byName = new Map<string, ProspectTeamConnection>()
    for (const connection of existing) {
      if (connection.profileUrlKey) byUrl.set(connection.profileUrlKey, connection)
      else if (connection.nameCompanyKey) byName.set(connection.nameCompanyKey, connection)
    }
    const index = buildPersonIndex(await loadMatchablePeople(em, scope))
    const touched: ProspectTeamConnection[] = []
    const matchedPersonIds: string[] = []
    let imported = 0
    let updated = 0
    await withAtomicFlush(
      em,
      [
        () => {
          for (const record of parsed.records) {
            const urlKey = profileUrlKey(record.profileUrl)
            const nameKey = nameCompanyKey(record.fullName, record.companyName)
            const current = (urlKey ? byUrl.get(urlKey) : undefined) ?? (!urlKey && nameKey ? byName.get(nameKey) : undefined)
            const match = matchConnection(record, index)
            if (current) {
              current.fullName = record.fullName
              current.companyName = record.companyName
              current.position = record.position
              current.profileUrl = record.profileUrl
              current.nameCompanyKey = nameKey
              current.connectedOn = record.connectedOn
              if (match && !current.customerPersonId) {
                current.customerPersonId = match.personId
                current.matchedAt = new Date()
                matchedPersonIds.push(match.personId)
              }
              touched.push(current)
              updated += 1
              continue
            }
            const connection = em.create(ProspectTeamConnection, {
              tenantId: scope.tenantId,
              organizationId: scope.organizationId,
              userId,
              customerPersonId: match?.personId ?? null,
              fullName: record.fullName,
              companyName: record.companyName,
              position: record.position,
              profileUrl: record.profileUrl,
              profileUrlKey: urlKey,
              nameCompanyKey: nameKey,
              strength: 'knows',
              source: 'linkedin_export',
              connectedOn: record.connectedOn,
              matchedAt: match ? new Date() : null,
            })
            em.persist(connection)
            if (urlKey) byUrl.set(urlKey, connection)
            else if (nameKey) byName.set(nameKey, connection)
            if (match) matchedPersonIds.push(match.personId)
            touched.push(connection)
            imported += 1
          }
        },
      ],
      { transaction: true, label: 'prospects.connections.import' },
    )
    await invalidateProspectsCache(
      ctx,
      PROSPECT_CONNECTION_RESOURCE_KIND,
      { id: userId, tenantId: scope.tenantId, organizationId: scope.organizationId },
      'prospects.connections.import',
    )
    await emitProspectsEvent(
      'prospects.connections.imported',
      {
        id: userId,
        userId,
        imported,
        updated,
        matched: matchedPersonIds.length,
        matchedPersonIds: Array.from(new Set(matchedPersonIds)).slice(0, 1000),
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
      },
      { persistent: true, tenantId: scope.tenantId, organizationId: scope.organizationId },
    )
    await rescorePeople(ctx, scope, matchedPersonIds)
    return {
      imported,
      updated,
      skipped: parsed.skipped.length,
      matched: matchedPersonIds.length,
      skippedLines: parsed.skipped.slice(0, 50),
    }
  },
  buildLog: async ({ result, ctx }) => {
    const { translate } = await resolveTranslations()
    return {
      actionLabel: translate('prospects.audit.connectionsImport', 'Import team connections'),
      resourceKind: PROSPECT_CONNECTION_RESOURCE_KIND,
      resourceId: actorUserId(ctx),
      tenantId: ctx.auth?.tenantId ?? null,
      organizationId: ctx.selectedOrganizationId ?? ctx.auth?.orgId ?? null,
      replayable: false,
      context: { imported: result.imported, updated: result.updated, skipped: result.skipped, matched: result.matched },
    }
  },
}

const createConnectionCommand: CommandHandler<ConnectionCreateInput, { connectionId: string }> = {
  id: 'prospects.connection.create',
  isUndoable: true,
  async execute(rawInput, ctx) {
    const input = parseCommandInput(connectionCreateSchema, rawInput)
    const scope = resolveScope(ctx, rawInput)
    const userId = requireActor(ctx)
    const em = forkEm(ctx)
    let personId = input.customerPersonId ?? null
    if (!personId) {
      const index = buildPersonIndex(await loadMatchablePeople(em, scope))
      personId = matchConnection(
        { fullName: input.fullName, companyName: input.companyName ?? null, profileUrl: input.profileUrl ?? null },
        index,
      )?.personId ?? null
    }
    const connection = em.create(ProspectTeamConnection, {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      userId,
      customerPersonId: personId,
      fullName: input.fullName,
      companyName: input.companyName ?? null,
      position: input.position ?? null,
      profileUrl: input.profileUrl ?? null,
      profileUrlKey: profileUrlKey(input.profileUrl ?? null),
      nameCompanyKey: nameCompanyKey(input.fullName, input.companyName ?? null),
      strength: input.strength ?? 'knows',
      source: 'manual',
      matchedAt: personId ? new Date() : null,
    })
    await withAtomicFlush(em, [() => { em.persist(connection) }], { transaction: true, label: 'prospects.connection.create' })
    await emitConnectionSideEffects(ctx, connection, 'created', false)
    await emitProspectsEvent(
      'prospects.connection.changed',
      {
        id: connection.id,
        connectionId: connection.id,
        userId,
        personId,
        strength: connection.strength,
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
      },
      { persistent: true, tenantId: scope.tenantId, organizationId: scope.organizationId },
    )
    if (personId) await rescorePeople(ctx, scope, [personId])
    return { connectionId: connection.id }
  },
  buildLog: async ({ result, ctx }) => {
    const { translate } = await resolveTranslations()
    const scope = resolveScope(ctx)
    return {
      actionLabel: translate('prospects.audit.connectionCreate', 'Add team connection'),
      resourceKind: PROSPECT_CONNECTION_RESOURCE_KIND,
      resourceId: result.connectionId,
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      payload: { undo: { connectionId: result.connectionId, tenantId: scope.tenantId, organizationId: scope.organizationId } },
    }
  },
  undo: async ({ logEntry, ctx }) => {
    const payload = extractUndoPayload<{ connectionId?: string; tenantId?: string; organizationId?: string }>(logEntry)
    if (!payload?.connectionId) return
    const scope = resolveUndoScope(ctx, payload)
    const em = forkEm(ctx)
    const connection = await requireConnection(em, scope, payload.connectionId)
    await withAtomicFlush(em, [() => { connection.deletedAt = new Date() }], { transaction: true, label: 'prospects.connection.create.undo' })
    await emitConnectionSideEffects(ctx, connection, 'deleted', true)
    if (connection.customerPersonId) await rescorePeople(ctx, scope, [connection.customerPersonId])
  },
}

const updateStrengthCommand: CommandHandler<ConnectionStrengthInput, { connectionId: string; strength: ConnectionStrength }> = {
  id: 'prospects.connection.update_strength',
  isUndoable: true,
  prepare: async (rawInput, ctx) => {
    const input = parseCommandInput(connectionStrengthSchema, rawInput)
    const scope = resolveScope(ctx, rawInput)
    const connection = await requireConnection(forkEm(ctx), scope, input.id)
    return { before: serializeConnection(connection) }
  },
  async execute(rawInput, ctx) {
    const input = parseCommandInput(connectionStrengthSchema, rawInput)
    const scope = resolveScope(ctx, rawInput)
    const userId = requireActor(ctx)
    const em = forkEm(ctx)
    const connection = await requireConnection(em, scope, input.id)
    if (connection.userId !== userId) {
      throw new CrudHttpError(403, { error: 'prospects.errors.notOwnConnection', code: 'not_own_connection' })
    }
    await enforceProspectsOptimisticLock(ctx, connection, PROSPECT_CONNECTION_RESOURCE_KIND)
    await withAtomicFlush(em, [() => { connection.strength = input.strength }], {
      transaction: true,
      label: 'prospects.connection.update_strength',
    })
    await emitConnectionSideEffects(ctx, connection, 'updated', false)
    await emitProspectsEvent(
      'prospects.connection.changed',
      {
        id: connection.id,
        connectionId: connection.id,
        userId,
        personId: connection.customerPersonId ?? null,
        strength: connection.strength,
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
      },
      { persistent: true, tenantId: scope.tenantId, organizationId: scope.organizationId },
    )
    if (connection.customerPersonId) await rescorePeople(ctx, scope, [connection.customerPersonId])
    return { connectionId: connection.id, strength: connection.strength }
  },
  captureAfter: async (rawInput, result, ctx) => {
    const scope = resolveScope(ctx, rawInput)
    return serializeConnection(await requireConnection(forkEm(ctx), scope, result.connectionId))
  },
  buildLog: async ({ result, snapshots }) => {
    const { translate } = await resolveTranslations()
    const before = (snapshots.before as ConnectionSnapshot | null | undefined) ?? null
    const after = (snapshots.after as ConnectionSnapshot | null | undefined) ?? null
    return {
      actionLabel: translate('prospects.audit.connectionStrength', 'Change connection strength'),
      resourceKind: PROSPECT_CONNECTION_RESOURCE_KIND,
      resourceId: result.connectionId,
      tenantId: after?.tenantId ?? before?.tenantId ?? null,
      organizationId: after?.organizationId ?? before?.organizationId ?? null,
      snapshotBefore: before,
      snapshotAfter: after,
      payload: { undo: { before, after } satisfies UndoPayload<ConnectionSnapshot> },
    }
  },
  undo: async ({ logEntry, ctx }) => {
    const payload = extractUndoPayload<UndoPayload<ConnectionSnapshot>>(logEntry)
    const before = payload?.before
    if (!before) return
    const scope = resolveUndoScope(ctx, before)
    const em = forkEm(ctx)
    const connection = await requireConnection(em, scope, before.id)
    await withAtomicFlush(em, [() => { connection.strength = before.strength }], {
      transaction: true,
      label: 'prospects.connection.update_strength.undo',
    })
    await emitConnectionSideEffects(ctx, connection, 'updated', true)
    if (connection.customerPersonId) await rescorePeople(ctx, scope, [connection.customerPersonId])
  },
}

const deleteConnectionCommand: CommandHandler<ConnectionDeleteInput, { connectionId: string }> = {
  id: 'prospects.connection.delete',
  isUndoable: true,
  prepare: async (rawInput, ctx) => {
    const input = parseCommandInput(connectionDeleteSchema, rawInput)
    const scope = resolveScope(ctx, rawInput)
    return { before: serializeConnection(await requireConnection(forkEm(ctx), scope, input.id)) }
  },
  async execute(rawInput, ctx) {
    const input = parseCommandInput(connectionDeleteSchema, rawInput)
    const scope = resolveScope(ctx, rawInput)
    const userId = requireActor(ctx)
    const em = forkEm(ctx)
    const connection = await requireConnection(em, scope, input.id)
    if (connection.userId !== userId) {
      throw new CrudHttpError(403, { error: 'prospects.errors.notOwnConnection', code: 'not_own_connection' })
    }
    await withAtomicFlush(em, [() => { connection.deletedAt = new Date() }], { transaction: true, label: 'prospects.connection.delete' })
    await emitConnectionSideEffects(ctx, connection, 'deleted', false)
    if (connection.customerPersonId) await rescorePeople(ctx, scope, [connection.customerPersonId])
    return { connectionId: connection.id }
  },
  buildLog: async ({ result, snapshots }) => {
    const { translate } = await resolveTranslations()
    const before = (snapshots.before as ConnectionSnapshot | null | undefined) ?? null
    return {
      actionLabel: translate('prospects.audit.connectionDelete', 'Remove team connection'),
      resourceKind: PROSPECT_CONNECTION_RESOURCE_KIND,
      resourceId: result.connectionId,
      tenantId: before?.tenantId ?? null,
      organizationId: before?.organizationId ?? null,
      snapshotBefore: before,
      payload: { undo: { before, after: null } satisfies UndoPayload<ConnectionSnapshot> },
    }
  },
  undo: async ({ logEntry, ctx }) => {
    const payload = extractUndoPayload<UndoPayload<ConnectionSnapshot>>(logEntry)
    const before = payload?.before
    if (!before) return
    const scope = resolveUndoScope(ctx, before)
    const em = forkEm(ctx)
    const [connection] = await findWithDecryption(
      em,
      ProspectTeamConnection,
      { id: before.id, tenantId: scope.tenantId, organizationId: scope.organizationId } as FilterQuery<ProspectTeamConnection>,
      {},
      scope,
    )
    if (!connection) return
    await withAtomicFlush(em, [() => { connection.deletedAt = null }], { transaction: true, label: 'prospects.connection.delete.undo' })
    await emitConnectionSideEffects(ctx, connection, 'created', true)
    if (connection.customerPersonId) await rescorePeople(ctx, scope, [connection.customerPersonId])
  },
}

registerCommand(importConnectionsCommand)
registerCommand(deleteConnectionCommand)
registerCommand(createConnectionCommand)
registerCommand(updateStrengthCommand)
