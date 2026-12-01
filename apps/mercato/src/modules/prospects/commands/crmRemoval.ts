import type { FilterQuery } from '@mikro-orm/postgresql'
import { z } from 'zod'
import { registerCommand, type CommandHandler, type CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { emitCrudSideEffects, emitCrudUndoSideEffects } from '@open-mercato/shared/lib/commands/helpers'
import { withAtomicFlush } from '@open-mercato/shared/lib/commands/flush'
import { extractUndoPayload } from '@open-mercato/shared/lib/commands/undo'
import type { DataEngine } from '@open-mercato/shared/lib/data/engine'
import { findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { Prospect, ProspectSeat } from '../data/entities'
import { PROSPECT_ENTITY_ID, PROSPECT_RESOURCE_KIND, PROSPECT_SEAT_ENTITY_ID, PROSPECT_SEAT_RESOURCE_KIND } from '../data/constants'
import { forkEm, invalidateProspectsCache, parseCommandInput, resolveScope, resolveUndoScope } from './shared'

export const personDetachSchema = z
  .object({
    tenantId: z.string().uuid().optional(),
    organizationId: z.string().uuid().optional(),
    customerPersonId: z.string().uuid(),
  })
  .strict()

export type PersonDetachInput = z.infer<typeof personDetachSchema>

type PersonDetachResult = { customerPersonId: string; seatIds: string[]; prospectIds: string[] }

type PersonDetachUndo = PersonDetachResult & { tenantId: string; organizationId: string }

async function emitRemoval(ctx: CommandRuntimeContext, rows: Array<ProspectSeat | Prospect>, undo: boolean): Promise<void> {
  const dataEngine = ctx.container.resolve('dataEngine') as DataEngine
  const emit = undo ? emitCrudUndoSideEffects : emitCrudSideEffects
  for (const row of rows) {
    const isSeat = row instanceof ProspectSeat
    const identifiers = { id: row.id, tenantId: row.tenantId, organizationId: row.organizationId }
    await emit({
      dataEngine,
      action: undo ? 'created' : 'deleted',
      entity: row,
      identifiers,
      indexer: { entityType: isSeat ? PROSPECT_SEAT_ENTITY_ID : PROSPECT_ENTITY_ID },
    })
    await invalidateProspectsCache(
      ctx,
      isSeat ? PROSPECT_SEAT_RESOURCE_KIND : PROSPECT_RESOURCE_KIND,
      identifiers,
      undo ? 'prospects.person.detach.undo' : 'prospects.person.detach',
    )
  }
}

const detachPersonCommand: CommandHandler<PersonDetachInput, PersonDetachResult> = {
  id: 'prospects.person.detach',
  isUndoable: true,
  async execute(rawInput, ctx) {
    const input = parseCommandInput(personDetachSchema, rawInput)
    const scope = resolveScope(ctx, rawInput)
    const em = forkEm(ctx)
    const where = {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      customerPersonId: input.customerPersonId,
      deletedAt: null,
    }
    const seats = await findWithDecryption(em, ProspectSeat, where as FilterQuery<ProspectSeat>, {}, scope)
    const prospects = await findWithDecryption(em, Prospect, where as FilterQuery<Prospect>, {}, scope)
    if (seats.length === 0 && prospects.length === 0) return { customerPersonId: input.customerPersonId, seatIds: [], prospectIds: [] }
    await withAtomicFlush(
      em,
      [
        () => {
          const now = new Date()
          for (const seat of seats) seat.deletedAt = now
          for (const prospect of prospects) prospect.deletedAt = now
        },
      ],
      { transaction: true, label: 'prospects.person.detach' },
    )
    await emitRemoval(ctx, [...seats, ...prospects], false)
    return { customerPersonId: input.customerPersonId, seatIds: seats.map((seat) => seat.id), prospectIds: prospects.map((prospect) => prospect.id) }
  },
  buildLog: async ({ input, result, ctx }) => {
    if (result.seatIds.length === 0 && result.prospectIds.length === 0) return { skipLog: true }
    const { translate } = await resolveTranslations()
    const scope = resolveScope(ctx, input)
    return {
      actionLabel: translate('prospects.audit.personDetach', 'Remove prospects of a deleted CRM person'),
      resourceKind: PROSPECT_RESOURCE_KIND,
      resourceId: result.prospectIds[0] ?? result.customerPersonId,
      relatedResourceKind: 'customers.person',
      relatedResourceId: result.customerPersonId,
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      payload: { undo: { ...result, ...scope } satisfies PersonDetachUndo },
    }
  },
  undo: async ({ logEntry, ctx }) => {
    const payload = extractUndoPayload<PersonDetachUndo>(logEntry)
    if (!payload) return
    const scope = resolveUndoScope(ctx, payload)
    const em = forkEm(ctx)
    const scoped = { tenantId: scope.tenantId, organizationId: scope.organizationId }
    const seats = payload.seatIds.length
      ? await findWithDecryption(em, ProspectSeat, { ...scoped, id: { $in: payload.seatIds } } as FilterQuery<ProspectSeat>, {}, scope)
      : []
    const prospects = payload.prospectIds.length
      ? await findWithDecryption(em, Prospect, { ...scoped, id: { $in: payload.prospectIds } } as FilterQuery<Prospect>, {}, scope)
      : []
    await withAtomicFlush(
      em,
      [
        () => {
          for (const seat of seats) seat.deletedAt = null
          for (const prospect of prospects) prospect.deletedAt = null
        },
      ],
      { transaction: true, label: 'prospects.person.detach.undo' },
    )
    await emitRemoval(ctx, [...seats, ...prospects], true)
  },
}

registerCommand(detachPersonCommand)
