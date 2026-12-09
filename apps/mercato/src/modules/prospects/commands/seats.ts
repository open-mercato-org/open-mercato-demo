import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import { registerCommand, type CommandHandler, type CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { emitCrudSideEffects, emitCrudUndoSideEffects } from '@open-mercato/shared/lib/commands/helpers'
import { withAtomicFlush } from '@open-mercato/shared/lib/commands/flush'
import { extractUndoPayload } from '@open-mercato/shared/lib/commands/undo'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import type { DataEngine } from '@open-mercato/shared/lib/data/engine'
import { findOneWithDecryption, findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { ProspectSeat } from '../data/entities'
import { PROSPECT_SEAT_ENTITY_ID, PROSPECT_SEAT_RESOURCE_KIND, type RecordOrigin, type SeatRole } from '../data/constants'
import {
  seatPromoteSchema,
  seatRemoveSchema,
  seatSetSchema,
  type SeatPromoteInput,
  type SeatRemoveInput,
  type SeatSetInput,
} from '../data/validators'
import { emitProspectsEvent } from '../events'
import {
  createCrmPerson,
  findPersonForSeat,
  isPersonLinkedToCompany,
  linkCrmPersonToCompany,
  loadCrmCompanies,
  loadCrmPeople,
  setCrmPersonOwner,
} from '../lib/crm'
import { rescoreAfterWrite } from '../lib/inlineRescore'
import { matchConnectionsToPerson } from '../lib/matching'
import { createPlaybookGateway } from '../lib/playbooks'
import { isAgentPrincipal } from '../lib/principal'
import { seatRoleForRank } from '../lib/rules'
import { ensureProspectRow } from './prospects'
import {
  actorUserId,
  onBehalfOfUserId,
  enforceProspectsOptimisticLock,
  forkEm,
  invalidateProspectsCache,
  isUniqueViolation,
  loadProfile,
  parseCommandInput,
  requireSeat,
  resolveScope,
  resolveUndoScope,
  type ProspectsScope,
} from './shared'

export type SeatSnapshot = {
  id: string
  tenantId: string
  organizationId: string
  customerCompanyId: string
  strategyId: string
  customerPersonId: string
  rank: number
  role: SeatRole
  seatTitle: string
  rationale: string | null
  sourceUrl: string | null
  origin: RecordOrigin
  deleted: boolean
}

type SeatUndoPayload = {
  before: SeatSnapshot | null
  after: SeatSnapshot | null
  swapped: SeatSnapshot | null
}

export type SeatSetResult = {
  seatId: string
  customerPersonId: string
  prospectId: string
  personCreated: boolean
  created: boolean
  matchedConnections: number
  previous: SeatSnapshot | null
}

export function serializeSeat(seat: ProspectSeat): SeatSnapshot {
  return {
    id: seat.id,
    tenantId: seat.tenantId,
    organizationId: seat.organizationId,
    customerCompanyId: seat.customerCompanyId,
    strategyId: seat.strategyId,
    customerPersonId: seat.customerPersonId,
    rank: seat.rank,
    role: seat.role,
    seatTitle: seat.seatTitle,
    rationale: seat.rationale ?? null,
    sourceUrl: seat.sourceUrl ?? null,
    origin: seat.origin,
    deleted: Boolean(seat.deletedAt),
  }
}

function isExistingPersonRef(person: SeatSetInput['person']): person is { customerPersonId: string } {
  return typeof (person as { customerPersonId?: unknown }).customerPersonId === 'string'
}

async function loadSeats(em: EntityManager, scope: ProspectsScope, companyId: string, strategyId: string): Promise<ProspectSeat[]> {
  return findWithDecryption(
    em,
    ProspectSeat,
    {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      customerCompanyId: companyId,
      strategyId,
      deletedAt: null,
    } as FilterQuery<ProspectSeat>,
    { orderBy: { rank: 'asc' } },
    scope,
  )
}

async function emitSeatSideEffects(
  ctx: CommandRuntimeContext,
  seat: ProspectSeat,
  action: 'created' | 'updated' | 'deleted',
  undo: boolean,
): Promise<void> {
  const dataEngine = ctx.container.resolve('dataEngine') as DataEngine
  const identifiers = { id: seat.id, tenantId: seat.tenantId, organizationId: seat.organizationId }
  const emit = undo ? emitCrudUndoSideEffects : emitCrudSideEffects
  await emit({ dataEngine, action, entity: seat, identifiers, indexer: { entityType: PROSPECT_SEAT_ENTITY_ID } })
  await invalidateProspectsCache(ctx, PROSPECT_SEAT_RESOURCE_KIND, identifiers, `prospects.seat.${action}`)
}

async function captureSeat(ctx: CommandRuntimeContext, id: string, hints?: unknown): Promise<SeatSnapshot | null> {
  const scope = resolveScope(ctx, hints)
  const seat = await findOneWithDecryption(
    forkEm(ctx),
    ProspectSeat,
    { id, tenantId: scope.tenantId, organizationId: scope.organizationId } as FilterQuery<ProspectSeat>,
    {},
    scope,
  )
  return seat ? serializeSeat(seat) : null
}

async function buildSeatLog(labelKey: string, fallback: string, seatId: string, payload: SeatUndoPayload) {
  const { translate } = await resolveTranslations()
  const reference = payload.after ?? payload.before
  return {
    actionLabel: translate(labelKey, fallback),
    resourceKind: PROSPECT_SEAT_RESOURCE_KIND,
    resourceId: seatId,
    parentResourceKind: 'customers.company',
    parentResourceId: reference?.customerCompanyId ?? null,
    tenantId: reference?.tenantId ?? null,
    organizationId: reference?.organizationId ?? null,
    snapshotBefore: payload.before,
    snapshotAfter: payload.after,
    payload: { undo: payload },
  }
}

async function resolveDefaultOwner(
  ctx: CommandRuntimeContext,
  em: EntityManager,
  scope: ProspectsScope,
  strategyId: string,
  profileCreatedBy: string | null,
  profileSource: string,
): Promise<string | null> {
  if (profileSource === 'import' && profileCreatedBy) return profileCreatedBy
  const manager = await createPlaybookGateway(ctx.container, scope).getManagerUserId(strategyId)
  if (manager) return manager
  const actor = actorUserId(ctx)
  if (actor && !(await isAgentPrincipal(em, scope, actor))) return actor
  const principal = onBehalfOfUserId(ctx)
  if (principal && !(await isAgentPrincipal(em, scope, principal))) return principal
  if (profileCreatedBy && !(await isAgentPrincipal(em, scope, profileCreatedBy))) return profileCreatedBy
  return null
}

async function swapRanks(em: EntityManager, first: ProspectSeat, second: ProspectSeat, label: string): Promise<void> {
  const firstRank = first.rank
  const secondRank = second.rank
  await withAtomicFlush(
    em,
    [
      () => {
        first.rank = 0
      },
      () => {
        second.rank = firstRank
        second.role = seatRoleForRank(firstRank)
      },
      () => {
        first.rank = secondRank
        first.role = seatRoleForRank(secondRank)
      },
    ],
    { transaction: true, label },
  )
}

const setSeatCommand: CommandHandler<SeatSetInput, SeatSetResult> = {
  id: 'prospects.seat.set',
  isUndoable: true,
  async execute(rawInput, ctx) {
    const input = parseCommandInput(seatSetSchema, rawInput)
    const scope = resolveScope(ctx, rawInput)
    const actor = actorUserId(ctx)
    const em = forkEm(ctx)
    const company = (await loadCrmCompanies(em, scope, [input.customerCompanyId])).get(input.customerCompanyId)
    if (!company) throw new CrudHttpError(404, { error: 'prospects.errors.companyNotFound' })
    const profile = await loadProfile(em, scope, input.customerCompanyId, input.strategyId)
    if (!profile) {
      throw new CrudHttpError(422, { error: 'prospects.errors.companyNotInStrategy', code: 'company_not_in_strategy' })
    }
    const origin: RecordOrigin =
      (await isAgentPrincipal(em, scope, actor)) || input.agentRunId ? 'agent' : input.origin ?? 'human'
    const defaultOwner = await resolveDefaultOwner(ctx, em, scope, input.strategyId, profile.createdByUserId ?? null, profile.source)

    let personId: string
    let personCreated = false
    if (isExistingPersonRef(input.person)) {
      personId = input.person.customerPersonId
      if (!(await loadCrmPeople(em, scope, [personId])).has(personId)) {
        throw new CrudHttpError(404, { error: 'prospects.errors.personNotFound' })
      }
    } else {
      const found = await findPersonForSeat(em, scope, {
        companyId: input.customerCompanyId,
        firstName: input.person.firstName,
        lastName: input.person.lastName,
        profileUrl: input.person.profileUrl ?? null,
      })
      if (found) {
        personId = found.personId
      } else {
        personId = await createCrmPerson(ctx, scope, {
          firstName: input.person.firstName,
          lastName: input.person.lastName,
          jobTitle: input.person.jobTitle ?? input.seatTitle,
          linkedInUrl: input.person.profileUrl ?? null,
          companyEntityId: input.customerCompanyId,
          ownerUserId: defaultOwner,
        })
        personCreated = true
      }
    }
    if (!personCreated && !(await isPersonLinkedToCompany(em, scope, personId, input.customerCompanyId))) {
      await linkCrmPersonToCompany(ctx, scope, personId, input.customerCompanyId)
    }
    const person = (await loadCrmPeople(em, scope, [personId])).get(personId)
    if (person && !person.ownerUserId && defaultOwner) await setCrmPersonOwner(ctx, scope, personId, defaultOwner)
    const ownerUserId = person?.ownerUserId ?? defaultOwner

    const seats = await loadSeats(em, scope, input.customerCompanyId, input.strategyId)
    const ownSeat = seats.find((seat) => seat.customerPersonId === personId) ?? null
    const occupant = seats.find((seat) => seat.rank === input.rank && seat.customerPersonId !== personId) ?? null
    const before = ownSeat ? serializeSeat(ownSeat) : null
    let swapped: SeatSnapshot | null = null
    let seat: ProspectSeat
    let created = false
    if (occupant && !ownSeat) {
      throw new CrudHttpError(409, {
        error: 'prospects.errors.seatRankTaken',
        code: 'rank_taken',
        fieldErrors: { rank: 'prospects.errors.seatRankTaken' },
      })
    }
    try {
      if (ownSeat) {
        seat = ownSeat
        if (occupant) {
          swapped = serializeSeat(occupant)
          await swapRanks(em, ownSeat, occupant, 'prospects.seat.set.swap')
        }
        await withAtomicFlush(
          em,
          [
            () => {
              seat.rank = input.rank
              seat.role = seatRoleForRank(input.rank)
              seat.seatTitle = input.seatTitle
              seat.rationale = input.rationale ?? null
              seat.sourceUrl = input.sourceUrl ?? seat.sourceUrl ?? null
              seat.origin = origin
              seat.agentRunId = input.agentRunId ?? seat.agentRunId ?? null
            },
          ],
          { transaction: true, label: 'prospects.seat.set.update' },
        )
      } else {
        seat = em.create(ProspectSeat, {
          tenantId: scope.tenantId,
          organizationId: scope.organizationId,
          customerCompanyId: input.customerCompanyId,
          strategyId: input.strategyId,
          customerPersonId: personId,
          rank: input.rank,
          role: seatRoleForRank(input.rank),
          seatTitle: input.seatTitle,
          rationale: input.rationale ?? null,
          sourceUrl: input.sourceUrl ?? null,
          origin,
          agentRunId: input.agentRunId ?? null,
        })
        await withAtomicFlush(em, [() => { em.persist(seat) }], { transaction: true, label: 'prospects.seat.set.create' })
        created = true
      }
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new CrudHttpError(409, { error: 'prospects.errors.seatRankTaken', code: 'rank_taken' })
      }
      throw error
    }

    const { prospect, created: prospectCreated } = await ensureProspectRow({
      em,
      scope,
      customerPersonId: personId,
      customerCompanyId: input.customerCompanyId,
      strategyId: input.strategyId,
      ownerUserId,
    })
    const matched = await matchConnectionsToPerson(em, scope, {
      personId,
      fullName: isExistingPersonRef(input.person)
        ? `${person?.firstName ?? ''} ${person?.lastName ?? ''}`.trim() || person?.displayName || null
        : `${input.person.firstName} ${input.person.lastName}`,
      companyNames: company.displayName ? [company.displayName] : [],
      profileUrl: isExistingPersonRef(input.person) ? person?.linkedInUrl ?? null : input.person.profileUrl ?? person?.linkedInUrl ?? null,
    })

    await emitSeatSideEffects(ctx, seat, created ? 'created' : 'updated', false)
    if (prospectCreated) {
      await emitProspectsEvent(
        'prospects.prospect.created',
        {
          id: prospect.id,
          prospectId: prospect.id,
          personId,
          companyId: input.customerCompanyId,
          strategyId: input.strategyId,
          ownerUserId: prospect.ownerUserId ?? null,
          tenantId: scope.tenantId,
          organizationId: scope.organizationId,
        },
        { persistent: true, tenantId: scope.tenantId, organizationId: scope.organizationId },
      )
    }
    if (matched.length > 0) {
      await emitProspectsEvent(
        'prospects.connection.matched',
        {
          id: personId,
          personId,
          connectionIds: matched.map((connection) => connection.id),
          tenantId: scope.tenantId,
          organizationId: scope.organizationId,
        },
        { persistent: true, tenantId: scope.tenantId, organizationId: scope.organizationId },
      )
    }
    await emitProspectsEvent(
      'prospects.seat.set',
      {
        id: seat.id,
        seatId: seat.id,
        prospectId: prospect.id,
        personId,
        companyId: input.customerCompanyId,
        strategyId: input.strategyId,
        rank: seat.rank,
        role: seat.role,
        origin,
        agentRunId: seat.agentRunId ?? null,
        personCreated,
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
      },
      { persistent: true, tenantId: scope.tenantId, organizationId: scope.organizationId },
    )
    await rescoreAfterWrite(ctx, scope, { customerPersonId: personId })
    if (swapped) await rescoreAfterWrite(ctx, scope, { customerPersonId: swapped.customerPersonId })
    return {
      seatId: seat.id,
      customerPersonId: personId,
      prospectId: prospect.id,
      personCreated,
      created,
      matchedConnections: matched.length,
      previous: before,
    }
  },
  captureAfter: async (rawInput, result, ctx) => captureSeat(ctx, result.seatId, rawInput),
  buildLog: async ({ result, snapshots }) =>
    buildSeatLog('prospects.audit.seatSet', 'Set seat', result.seatId, {
      before: result.previous,
      after: (snapshots.after as SeatSnapshot | null | undefined) ?? null,
      swapped: null,
    }),
  undo: async ({ logEntry, ctx }) => {
    const payload = extractUndoPayload<SeatUndoPayload>(logEntry)
    const after = payload?.after
    if (!after) return
    const scope = resolveUndoScope(ctx, after)
    const em = forkEm(ctx)
    const seat = await requireSeat(em, scope, after.id)
    if (!payload?.before) {
      await withAtomicFlush(em, [() => { seat.deletedAt = new Date() }], { transaction: true, label: 'prospects.seat.set.undo' })
      await emitSeatSideEffects(ctx, seat, 'deleted', true)
    } else {
      const before = payload.before
      await withAtomicFlush(
        em,
        [
          () => {
            seat.seatTitle = before.seatTitle
            seat.rationale = before.rationale
            seat.sourceUrl = before.sourceUrl
          },
        ],
        { transaction: true, label: 'prospects.seat.set.undo' },
      )
      await emitSeatSideEffects(ctx, seat, 'updated', true)
    }
    await rescoreAfterWrite(ctx, scope, { customerPersonId: seat.customerPersonId })
  },
}

const promoteSeatCommand: CommandHandler<SeatPromoteInput, { seatId: string; demotedSeatId: string | null }> = {
  id: 'prospects.seat.promote',
  isUndoable: true,
  prepare: async (rawInput, ctx) => {
    const input = parseCommandInput(seatPromoteSchema, rawInput)
    return { before: await captureSeat(ctx, input.id, rawInput) }
  },
  async execute(rawInput, ctx) {
    const input = parseCommandInput(seatPromoteSchema, rawInput)
    const scope = resolveScope(ctx, rawInput)
    const em = forkEm(ctx)
    const seat = await requireSeat(em, scope, input.id)
    await enforceProspectsOptimisticLock(ctx, seat, PROSPECT_SEAT_RESOURCE_KIND)
    if (seat.rank === 1) {
      throw new CrudHttpError(422, { error: 'prospects.errors.seatAlreadyChampion', code: 'already_champion' })
    }
    const seats = await loadSeats(em, scope, seat.customerCompanyId, seat.strategyId)
    const champion = seats.find((entry) => entry.rank === 1) ?? null
    if (champion) {
      await swapRanks(em, seat, champion, 'prospects.seat.promote')
    } else {
      await withAtomicFlush(
        em,
        [
          () => {
            seat.rank = 1
            seat.role = 'champion'
          },
        ],
        { transaction: true, label: 'prospects.seat.promote' },
      )
    }
    await emitSeatSideEffects(ctx, seat, 'updated', false)
    if (champion) await emitSeatSideEffects(ctx, champion, 'updated', false)
    await emitProspectsEvent(
      'prospects.seat.promoted',
      {
        id: seat.id,
        seatId: seat.id,
        personId: seat.customerPersonId,
        demotedSeatId: champion?.id ?? null,
        demotedPersonId: champion?.customerPersonId ?? null,
        companyId: seat.customerCompanyId,
        strategyId: seat.strategyId,
        tenantId: seat.tenantId,
        organizationId: seat.organizationId,
      },
      { persistent: true, tenantId: seat.tenantId, organizationId: seat.organizationId },
    )
    await rescoreAfterWrite(ctx, scope, { customerCompanyId: seat.customerCompanyId, strategyId: seat.strategyId })
    return { seatId: seat.id, demotedSeatId: champion?.id ?? null }
  },
  captureAfter: async (rawInput, result, ctx) => captureSeat(ctx, result.seatId, rawInput),
  buildLog: async ({ result, snapshots }) =>
    buildSeatLog('prospects.audit.seatPromote', 'Promote seat', result.seatId, {
      before: (snapshots.before as SeatSnapshot | null | undefined) ?? null,
      after: (snapshots.after as SeatSnapshot | null | undefined) ?? null,
      swapped: null,
    }),
  undo: async ({ logEntry, ctx }) => {
    const payload = extractUndoPayload<SeatUndoPayload>(logEntry)
    const before = payload?.before
    if (!before) return
    const scope = resolveUndoScope(ctx, before)
    const em = forkEm(ctx)
    const seat = await requireSeat(em, scope, before.id)
    const seats = await loadSeats(em, scope, seat.customerCompanyId, seat.strategyId)
    const occupant = seats.find((entry) => entry.rank === before.rank && entry.id !== seat.id) ?? null
    if (occupant) {
      await swapRanks(em, seat, occupant, 'prospects.seat.promote.undo')
      await emitSeatSideEffects(ctx, occupant, 'updated', true)
    } else {
      await withAtomicFlush(
        em,
        [
          () => {
            seat.rank = before.rank
            seat.role = before.role
          },
        ],
        { transaction: true, label: 'prospects.seat.promote.undo' },
      )
    }
    await emitSeatSideEffects(ctx, seat, 'updated', true)
  },
}

const removeSeatCommand: CommandHandler<SeatRemoveInput, { seatId: string }> = {
  id: 'prospects.seat.remove',
  isUndoable: true,
  prepare: async (rawInput, ctx) => {
    const input = parseCommandInput(seatRemoveSchema, rawInput)
    return { before: await captureSeat(ctx, input.id, rawInput) }
  },
  async execute(rawInput, ctx) {
    const input = parseCommandInput(seatRemoveSchema, rawInput)
    const scope = resolveScope(ctx, rawInput)
    const em = forkEm(ctx)
    const seat = await requireSeat(em, scope, input.id)
    await enforceProspectsOptimisticLock(ctx, seat, PROSPECT_SEAT_RESOURCE_KIND)
    await withAtomicFlush(em, [() => { seat.deletedAt = new Date() }], { transaction: true, label: 'prospects.seat.remove' })
    await emitSeatSideEffects(ctx, seat, 'deleted', false)
    await emitProspectsEvent(
      'prospects.seat.removed',
      {
        id: seat.id,
        seatId: seat.id,
        personId: seat.customerPersonId,
        companyId: seat.customerCompanyId,
        strategyId: seat.strategyId,
        tenantId: seat.tenantId,
        organizationId: seat.organizationId,
      },
      { persistent: true, tenantId: seat.tenantId, organizationId: seat.organizationId },
    )
    await rescoreAfterWrite(ctx, scope, { customerPersonId: seat.customerPersonId })
    return { seatId: seat.id }
  },
  buildLog: async ({ result, snapshots }) =>
    buildSeatLog('prospects.audit.seatRemove', 'Remove seat', result.seatId, {
      before: (snapshots.before as SeatSnapshot | null | undefined) ?? null,
      after: null,
      swapped: null,
    }),
  undo: async ({ logEntry, ctx }) => {
    const payload = extractUndoPayload<SeatUndoPayload>(logEntry)
    const before = payload?.before
    if (!before) return
    const scope = resolveUndoScope(ctx, before)
    const em = forkEm(ctx)
    const seat = await findOneWithDecryption(
      em,
      ProspectSeat,
      { id: before.id, tenantId: scope.tenantId, organizationId: scope.organizationId } as FilterQuery<ProspectSeat>,
      {},
      scope,
    )
    if (!seat) return
    const seats = await loadSeats(em, scope, seat.customerCompanyId, seat.strategyId)
    if (seats.some((entry) => entry.rank === before.rank)) {
      throw new CrudHttpError(409, { error: 'prospects.errors.seatRankTaken', code: 'rank_taken' })
    }
    await withAtomicFlush(em, [() => { seat.deletedAt = null }], { transaction: true, label: 'prospects.seat.remove.undo' })
    await emitSeatSideEffects(ctx, seat, 'created', true)
    await rescoreAfterWrite(ctx, scope, { customerPersonId: seat.customerPersonId })
  },
}

registerCommand(setSeatCommand)
registerCommand(promoteSeatCommand)
registerCommand(removeSeatCommand)
