import { randomUUID } from 'node:crypto'
import type { EntityManager, RequiredEntityData } from '@mikro-orm/postgresql'
import { registerCommand, type CommandHandler, type CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { withAtomicFlush } from '@open-mercato/shared/lib/commands/flush'
import { extractUndoPayload, type UndoPayload } from '@open-mercato/shared/lib/commands/undo'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import type { CrudEventsConfig, CrudIndexerConfig } from '@open-mercato/shared/lib/crud/types'
import { isUniqueViolation } from '@open-mercato/shared/lib/db/pg-errors'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import {
  DRAFT_ENTITY_ID,
  DRAFT_RESOURCE_KIND,
  type DraftChannel,
  type DraftOrigin,
  type DraftStatus,
} from '../data/constants'
import { OutreachDraft, type FigureUsed, type HookMatchReason } from '../data/entities'
import {
  draftApproveSchema,
  draftCreateSchema,
  draftDiscardSchema,
  draftSupersedeSchema,
  draftUpdateSchema,
  type DraftApproveInput,
  type DraftCreateInput,
  type DraftDiscardInput,
  type DraftSupersedeInput,
  type DraftUpdateInput,
} from '../data/validators'
import { emitOutreachEvent } from '../events'
import { serializeDraft, type DraftSnapshot } from '../lib/serialization'
import { countCharacters } from '../lib/channels'
import { decideOwnerOrOperator, evaluateDraftGuards, type GuardMatch } from '../lib/guards'
import { requirePeerProspect, resolveOutreachPeers, runHookMatch, type PeerHookMatch, type PeerProspect } from '../lib/peers'
import { findActiveDrafts, findDraft, findPendingConnectionRequest } from '../lib/queries'
import type { OutreachScope } from '../lib/runtime'
import {
  actorUserId,
  emitOutreachCrud,
  enforceOptimisticLock,
  forkEm,
  isAgentPrincipal,
  parseCommandInput,
  resolveScope,
  resolveUndoScope,
  throwAccessDenied,
  throwGuardViolation,
} from './shared'

export { serializeDraft, type DraftSnapshot }

export type DraftCreateResult = { id: string; supersededIds: string[] }

type DraftCreateUndo = UndoPayload<DraftSnapshot> & { superseded?: DraftSnapshot[] }

export const draftCrudEvents: CrudEventsConfig<OutreachDraft> = {
  module: 'outreach',
  entity: 'draft',
  persistent: true,
  buildPayload: (ctx) => ({
    id: ctx.identifiers.id,
    tenantId: ctx.identifiers.tenantId,
    organizationId: ctx.identifiers.organizationId,
    prospectId: ctx.entity?.prospectId ?? null,
    customerPersonId: ctx.entity?.customerPersonId ?? null,
    hookId: ctx.entity?.hookId ?? null,
    channel: ctx.entity?.channel ?? null,
    status: ctx.entity?.status ?? null,
    origin: ctx.entity?.origin ?? null,
  }),
}

export const draftCrudIndexer: CrudIndexerConfig<OutreachDraft> = { entityType: DRAFT_ENTITY_ID }

function applyDraftSnapshot(draft: OutreachDraft, snapshot: DraftSnapshot): void {
  draft.hookTitle = snapshot.hookTitle
  draft.hookMatchReason = snapshot.hookMatchReason
  draft.subject = snapshot.subject
  draft.body = snapshot.body
  draft.originalBody = snapshot.originalBody
  draft.charCount = snapshot.charCount
  draft.status = snapshot.status
  draft.factsUsed = [...snapshot.factsUsed]
  draft.figuresUsed = snapshot.figuresUsed.map((figure) => ({ ...figure }))
  draft.edited = snapshot.edited
  draft.approvedByUserId = snapshot.approvedByUserId
  draft.approvedAt = snapshot.approvedAt ? new Date(snapshot.approvedAt) : null
  draft.supersededReason = snapshot.supersededReason
}

async function requireDraft(em: EntityManager, scope: OutreachScope, id: string): Promise<OutreachDraft> {
  const draft = await findDraft(em, scope, id)
  if (!draft) throw new CrudHttpError(404, { error: 'outreach.errors.draftNotFound', code: 'draft_not_found' })
  return draft
}

async function captureDraft(ctx: CommandRuntimeContext, id: string, hints?: unknown): Promise<DraftSnapshot | null> {
  const scope = resolveScope(ctx, hints)
  const draft = await findDraft(forkEm(ctx), scope, id)
  return draft ? serializeDraft(draft) : null
}

async function buildDraftLog(
  label: [string, string],
  resourceId: string,
  snapshots: { before?: unknown; after?: unknown },
  extra?: Record<string, unknown>,
) {
  const { translate } = await resolveTranslations()
  const before = (snapshots.before as DraftSnapshot | null | undefined) ?? null
  const after = (snapshots.after as DraftSnapshot | null | undefined) ?? null
  return {
    actionLabel: translate(label[0], label[1]),
    resourceKind: DRAFT_RESOURCE_KIND,
    resourceId,
    parentResourceKind: 'customers.person',
    parentResourceId: after?.customerPersonId ?? before?.customerPersonId ?? null,
    tenantId: after?.tenantId ?? before?.tenantId ?? null,
    organizationId: after?.organizationId ?? before?.organizationId ?? null,
    snapshotBefore: before,
    snapshotAfter: after,
    payload: { undo: { before, after, ...(extra ?? {}) } },
  }
}

async function emitDraftLifecycle(
  eventId: 'outreach.draft.edited' | 'outreach.draft.approved' | 'outreach.draft.discarded' | 'outreach.draft.superseded',
  draft: OutreachDraft,
  extra: Record<string, unknown> = {},
): Promise<void> {
  await emitOutreachEvent(
    eventId,
    {
      id: draft.id,
      draftId: draft.id,
      prospectId: draft.prospectId,
      customerPersonId: draft.customerPersonId,
      hookId: draft.hookId,
      channel: draft.channel,
      status: draft.status,
      tenantId: draft.tenantId,
      organizationId: draft.organizationId,
      ...extra,
    },
    { persistent: true, tenantId: draft.tenantId, organizationId: draft.organizationId },
  )
}

function toMatchReason(match: PeerHookMatch | GuardMatch | null | undefined, now: Date): HookMatchReason | null {
  if (!match?.hook) return null
  return { useWhen: match.reason.useWhen, dontUseWhen: match.reason.dontUseWhen, matchedAt: now.toISOString() }
}

type GuardRun = {
  prospect: PeerProspect
  hookId: string
  hookTitle: string
  figuresUsed: FigureUsed[]
  match: PeerHookMatch | null
}

async function runDraftGuards(
  ctx: CommandRuntimeContext,
  em: EntityManager,
  scope: OutreachScope,
  input: {
    prospectId: string
    channel: DraftChannel
    hookId: string | null
    subject: string | null
    body: string
    factIds: string[]
    checkMatch: boolean
  },
): Promise<GuardRun> {
  const peers = resolveOutreachPeers(ctx.container)
  const prospect = await requirePeerProspect(peers, scope, input.prospectId)
  const pending = await findPendingConnectionRequest(em, scope, input.prospectId)
  const needsMatch = input.checkMatch || !input.hookId
  const match = needsMatch ? await runHookMatch(peers, scope, input.prospectId, input.channel) : null
  const hookId = input.hookId ?? match?.hook?.id ?? null
  if (!hookId) {
    await throwGuardViolation({
      status: 422,
      code: 'hook_no_longer_matches',
      field: 'hookId',
      details: { hookId: null, matchedHookId: null, rejection: match?.closestRejection ?? null },
    })
  }
  const resolvedHookId = hookId as string
  const [hook, facts] = await Promise.all([
    peers.playbooks.getHook(scope, resolvedHookId),
    peers.prospects.getFacts(input.factIds, scope),
  ])
  const outcome = evaluateDraftGuards({
    channel: input.channel,
    subject: input.subject,
    body: input.body,
    factIds: input.factIds,
    prospect: { customerCompanyId: prospect.customerCompanyId, outreachState: prospect.outreachState },
    pendingConnection: !!pending,
    hook: hook
      ? {
          id: hook.id,
          title: hook.title,
          status: hook.status,
          channels: hook.channels ?? [],
          publishedFigures: hook.publishedFigures ?? [],
        }
      : null,
    facts: facts.map((fact) => ({ id: fact.id, status: fact.status, customerCompanyId: fact.customerCompanyId })),
    match,
    checkMatch: input.checkMatch,
  })
  if (!outcome.ok) await throwGuardViolation(outcome.violation)
  const figuresUsed = outcome.ok ? outcome.figuresUsed : []
  return { prospect, hookId: resolvedHookId, hookTitle: hook?.title ?? '', figuresUsed, match }
}

async function requireApprover(ctx: CommandRuntimeContext, em: EntityManager, scope: OutreachScope, prospect: PeerProspect): Promise<string> {
  const actor = actorUserId(ctx)
  const decision = decideOwnerOrOperator({
    actorUserId: actor,
    systemActor: false,
    isAgent: await isAgentPrincipal(em, scope, actor),
    ownerUserId: prospect.ownerUserId,
    operatorUserId: prospect.operatorUserId,
  })
  if (!decision.allowed || !actor) return throwAccessDenied(decision.allowed ? 'not_owner_or_operator' : decision.code)
  return actor
}

async function persistGuarded(em: EntityManager, label: string, steps: Array<() => void | Promise<void>>): Promise<void> {
  try {
    await withAtomicFlush(em, steps, { transaction: true, label })
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new CrudHttpError(409, { error: 'outreach.errors.activeDraftExists', code: 'active_draft_exists' })
    }
    throw err
  }
}

const createDraftCommand: CommandHandler<DraftCreateInput, DraftCreateResult> = {
  id: 'outreach.draft.create',
  isUndoable: true,
  async execute(rawInput, ctx) {
    const input = parseCommandInput(draftCreateSchema, rawInput)
    const scope = resolveScope(ctx, rawInput)
    const em = forkEm(ctx)
    const subject = input.subject ?? null
    const guard = await runDraftGuards(ctx, em, scope, {
      prospectId: input.prospectId,
      channel: input.channel,
      hookId: input.hookId ?? null,
      subject,
      body: input.body,
      factIds: input.factsUsed,
      checkMatch: true,
    })
    const actor = actorUserId(ctx)
    const origin: DraftOrigin = (await isAgentPrincipal(em, scope, actor)) ? 'agent' : input.origin ?? 'human'
    const previous = await findActiveDrafts(em, scope, { prospectId: input.prospectId, channel: input.channel })
    const now = new Date()
    let draft!: OutreachDraft
    await persistGuarded(em, 'outreach.draft.create', [
      () => {
        for (const old of previous) {
          old.status = 'superseded'
          old.supersededReason = 'newer_draft'
          old.updatedAt = now
        }
      },
      () => {
        draft = em.create(OutreachDraft, {
          id: randomUUID(),
          tenantId: scope.tenantId,
          organizationId: scope.organizationId,
          prospectId: input.prospectId,
          customerPersonId: guard.prospect.customerPersonId,
          hookId: guard.hookId,
          hookTitle: guard.hookTitle || null,
          hookMatchReason: toMatchReason(guard.match, now),
          channel: input.channel,
          subject,
          body: input.body,
          originalBody: null,
          charCount: countCharacters(input.body),
          status: 'pending_approval',
          factsUsed: Array.from(new Set(input.factsUsed)),
          figuresUsed: guard.figuresUsed,
          origin,
          agentRunId: input.agentRunId ?? null,
          edited: false,
          createdByUserId: actor,
        } as RequiredEntityData<OutreachDraft>)
        em.persist(draft)
      },
    ])
    for (const old of previous) {
      await emitOutreachCrud(ctx, { action: 'updated', entity: old, events: draftCrudEvents, indexer: draftCrudIndexer, resourceKind: DRAFT_RESOURCE_KIND })
      await emitDraftLifecycle('outreach.draft.superseded', old, { reason: 'newer_draft', supersededById: draft.id })
    }
    await emitOutreachCrud(ctx, { action: 'created', entity: draft, events: draftCrudEvents, indexer: draftCrudIndexer, resourceKind: DRAFT_RESOURCE_KIND })
    return { id: draft.id, supersededIds: previous.map((old) => old.id) }
  },
  prepare: async (rawInput, ctx) => {
    const parsed = draftCreateSchema.safeParse(rawInput ?? {})
    if (!parsed.success) return {}
    const scope = resolveScope(ctx, rawInput)
    const previous = await findActiveDrafts(forkEm(ctx), scope, { prospectId: parsed.data.prospectId, channel: parsed.data.channel })
    return { before: previous.length > 0 ? { superseded: previous.map(serializeDraft) } : null }
  },
  captureAfter: async (rawInput, result, ctx) => captureDraft(ctx, result.id, rawInput),
  buildLog: async ({ result, snapshots }) => {
    const before = snapshots.before as { superseded?: DraftSnapshot[] } | null | undefined
    return buildDraftLog(['outreach.audit.draft.create', 'Create outreach draft'], result.id, { after: snapshots.after }, {
      superseded: before?.superseded ?? [],
    })
  },
  undo: async ({ logEntry, ctx }) => {
    const payload = extractUndoPayload<DraftCreateUndo>(logEntry)
    const after = payload?.after
    if (!after) return
    const scope = resolveUndoScope(ctx, after)
    const em = forkEm(ctx)
    const created = await findDraft(em, scope, after.id)
    const restored: OutreachDraft[] = []
    for (const snapshot of payload?.superseded ?? []) {
      const old = await findDraft(em, scope, snapshot.id)
      if (old) restored.push(old)
    }
    await persistGuarded(em, 'outreach.draft.create.undo', [
      () => {
        if (created) created.deletedAt = new Date()
      },
      () => {
        for (const old of restored) {
          const snapshot = (payload?.superseded ?? []).find((entry) => entry.id === old.id)
          if (snapshot) applyDraftSnapshot(old, snapshot)
          old.updatedAt = new Date()
        }
      },
    ])
    if (created) {
      await emitOutreachCrud(ctx, { action: 'deleted', entity: created, events: draftCrudEvents, indexer: draftCrudIndexer, resourceKind: DRAFT_RESOURCE_KIND, undo: true })
    }
    for (const old of restored) {
      await emitOutreachCrud(ctx, { action: 'updated', entity: old, events: draftCrudEvents, indexer: draftCrudIndexer, resourceKind: DRAFT_RESOURCE_KIND, undo: true })
    }
  },
}

async function restoreDraft(ctx: CommandRuntimeContext, before: DraftSnapshot, label: string): Promise<void> {
  const scope = resolveUndoScope(ctx, before)
  const em = forkEm(ctx)
  const draft = await requireDraft(em, scope, before.id)
  await persistGuarded(em, label, [
    () => {
      applyDraftSnapshot(draft, before)
      draft.updatedAt = new Date()
    },
  ])
  await emitOutreachCrud(ctx, { action: 'updated', entity: draft, events: draftCrudEvents, indexer: draftCrudIndexer, resourceKind: DRAFT_RESOURCE_KIND, undo: true })
}

function undoToBefore(label: string): CommandHandler<unknown, unknown>['undo'] {
  return async ({ logEntry, ctx }) => {
    const before = extractUndoPayload<UndoPayload<DraftSnapshot>>(logEntry)?.before
    if (!before) return
    await restoreDraft(ctx, before, label)
  }
}

const updateDraftCommand: CommandHandler<DraftUpdateInput, { id: string }> = {
  id: 'outreach.draft.update',
  isUndoable: true,
  prepare: async (rawInput, ctx) => {
    const input = parseCommandInput(draftUpdateSchema, rawInput)
    return { before: await captureDraft(ctx, input.id, rawInput) }
  },
  async execute(rawInput, ctx) {
    const input = parseCommandInput(draftUpdateSchema, rawInput)
    const scope = resolveScope(ctx, rawInput)
    const em = forkEm(ctx)
    const draft = await requireDraft(em, scope, input.id)
    await enforceOptimisticLock(ctx, draft, DRAFT_RESOURCE_KIND)
    if (draft.status !== 'pending_approval') {
      throw new CrudHttpError(409, { error: 'outreach.errors.draftNotEditable', code: 'draft_not_editable' })
    }
    const body = input.body ?? draft.body
    const subject = input.subject === undefined ? draft.subject ?? null : input.subject ?? null
    const factIds = input.factsUsed ? Array.from(new Set(input.factsUsed)) : [...draft.factsUsed]
    const guard = await runDraftGuards(ctx, em, scope, {
      prospectId: draft.prospectId,
      channel: draft.channel,
      hookId: draft.hookId,
      subject,
      body,
      factIds,
      checkMatch: false,
    })
    const textChanged = body !== draft.body || subject !== (draft.subject ?? null)
    await persistGuarded(em, 'outreach.draft.update', [
      () => {
        if (textChanged && !draft.edited) {
          draft.originalBody = draft.body
          draft.edited = true
        }
        draft.body = body
        draft.subject = subject
        draft.charCount = countCharacters(body)
        draft.factsUsed = factIds
        draft.figuresUsed = guard.figuresUsed
        draft.updatedAt = new Date()
      },
    ])
    await emitOutreachCrud(ctx, { action: 'updated', entity: draft, events: draftCrudEvents, indexer: draftCrudIndexer, resourceKind: DRAFT_RESOURCE_KIND })
    await emitDraftLifecycle('outreach.draft.edited', draft, { actorUserId: actorUserId(ctx) })
    return { id: draft.id }
  },
  captureAfter: async (rawInput, result, ctx) => captureDraft(ctx, result.id, rawInput),
  buildLog: async ({ result, snapshots }) => buildDraftLog(['outreach.audit.draft.update', 'Edit outreach draft'], result.id, snapshots),
  undo: undoToBefore('outreach.draft.update.undo'),
}

const approveDraftCommand: CommandHandler<DraftApproveInput, { id: string; status: DraftStatus }> = {
  id: 'outreach.draft.approve',
  isUndoable: true,
  prepare: async (rawInput, ctx) => {
    const input = parseCommandInput(draftApproveSchema, rawInput)
    return { before: await captureDraft(ctx, input.id, rawInput) }
  },
  async execute(rawInput, ctx) {
    const input = parseCommandInput(draftApproveSchema, rawInput)
    const scope = resolveScope(ctx, rawInput)
    const em = forkEm(ctx)
    const draft = await requireDraft(em, scope, input.id)
    await enforceOptimisticLock(ctx, draft, DRAFT_RESOURCE_KIND)
    if (draft.status !== 'pending_approval') {
      throw new CrudHttpError(409, { error: 'outreach.errors.draftNotPending', code: 'draft_not_pending' })
    }
    const peers = resolveOutreachPeers(ctx.container)
    const prospect = await requirePeerProspect(peers, scope, draft.prospectId)
    const approver = await requireApprover(ctx, em, scope, prospect)
    const guard = await runDraftGuards(ctx, em, scope, {
      prospectId: draft.prospectId,
      channel: draft.channel,
      hookId: draft.hookId,
      subject: draft.subject ?? null,
      body: draft.body,
      factIds: [...draft.factsUsed],
      checkMatch: true,
    })
    const now = new Date()
    await persistGuarded(em, 'outreach.draft.approve', [
      () => {
        draft.status = 'approved'
        draft.approvedByUserId = approver
        draft.approvedAt = now
        draft.figuresUsed = guard.figuresUsed
        draft.hookMatchReason = toMatchReason(guard.match, now) ?? draft.hookMatchReason ?? null
        draft.updatedAt = now
      },
    ])
    await emitOutreachCrud(ctx, { action: 'updated', entity: draft, events: draftCrudEvents, indexer: draftCrudIndexer, resourceKind: DRAFT_RESOURCE_KIND })
    await emitDraftLifecycle('outreach.draft.approved', draft, {
      approvedByUserId: approver,
      ownerUserId: prospect.ownerUserId,
      operatorUserId: prospect.operatorUserId,
    })
    return { id: draft.id, status: draft.status }
  },
  captureAfter: async (rawInput, result, ctx) => captureDraft(ctx, result.id, rawInput),
  buildLog: async ({ result, snapshots }) => buildDraftLog(['outreach.audit.draft.approve', 'Approve outreach draft'], result.id, snapshots),
  undo: undoToBefore('outreach.draft.approve.undo'),
}

const discardDraftCommand: CommandHandler<DraftDiscardInput, { id: string; status: DraftStatus }> = {
  id: 'outreach.draft.discard',
  isUndoable: true,
  prepare: async (rawInput, ctx) => {
    const input = parseCommandInput(draftDiscardSchema, rawInput)
    return { before: await captureDraft(ctx, input.id, rawInput) }
  },
  async execute(rawInput, ctx) {
    const input = parseCommandInput(draftDiscardSchema, rawInput)
    const scope = resolveScope(ctx, rawInput)
    const em = forkEm(ctx)
    const draft = await requireDraft(em, scope, input.id)
    await enforceOptimisticLock(ctx, draft, DRAFT_RESOURCE_KIND)
    if (draft.status !== 'pending_approval' && draft.status !== 'approved') {
      throw new CrudHttpError(409, { error: 'outreach.errors.draftNotActive', code: 'draft_not_active' })
    }
    await persistGuarded(em, 'outreach.draft.discard', [
      () => {
        draft.status = 'discarded'
        draft.updatedAt = new Date()
      },
    ])
    await emitOutreachCrud(ctx, { action: 'updated', entity: draft, events: draftCrudEvents, indexer: draftCrudIndexer, resourceKind: DRAFT_RESOURCE_KIND })
    await emitDraftLifecycle('outreach.draft.discarded', draft, { reason: input.reason ?? null, actorUserId: actorUserId(ctx) })
    return { id: draft.id, status: draft.status }
  },
  captureAfter: async (rawInput, result, ctx) => captureDraft(ctx, result.id, rawInput),
  buildLog: async ({ input, result, snapshots }) => {
    const log = await buildDraftLog(['outreach.audit.draft.discard', 'Discard outreach draft'], result.id, snapshots)
    return { ...log, context: { reason: (input as DraftDiscardInput | undefined)?.reason ?? null } }
  },
  undo: undoToBefore('outreach.draft.discard.undo'),
}

const supersedeDraftCommand: CommandHandler<DraftSupersedeInput, { id: string; status: DraftStatus; changed: boolean }> = {
  id: 'outreach.draft.supersede',
  isUndoable: true,
  prepare: async (rawInput, ctx) => {
    const input = parseCommandInput(draftSupersedeSchema, rawInput)
    return { before: await captureDraft(ctx, input.id, rawInput) }
  },
  async execute(rawInput, ctx) {
    const input = parseCommandInput(draftSupersedeSchema, rawInput)
    const scope = resolveScope(ctx, rawInput)
    const em = forkEm(ctx)
    const draft = await requireDraft(em, scope, input.id)
    if (draft.status !== 'pending_approval' && draft.status !== 'approved') {
      return { id: draft.id, status: draft.status, changed: false }
    }
    await persistGuarded(em, 'outreach.draft.supersede', [
      () => {
        draft.status = 'superseded'
        draft.supersededReason = input.reason
        draft.updatedAt = new Date()
      },
    ])
    await emitOutreachCrud(ctx, { action: 'updated', entity: draft, events: draftCrudEvents, indexer: draftCrudIndexer, resourceKind: DRAFT_RESOURCE_KIND })
    await emitDraftLifecycle('outreach.draft.superseded', draft, { reason: input.reason })
    return { id: draft.id, status: draft.status, changed: true }
  },
  captureAfter: async (rawInput, result, ctx) => captureDraft(ctx, result.id, rawInput),
  buildLog: async ({ result, snapshots }) => buildDraftLog(['outreach.audit.draft.supersede', 'Supersede outreach draft'], result.id, snapshots),
  undo: undoToBefore('outreach.draft.supersede.undo'),
}

registerCommand(createDraftCommand)
registerCommand(updateDraftCommand)
registerCommand(approveDraftCommand)
registerCommand(discardDraftCommand)
registerCommand(supersedeDraftCommand)
