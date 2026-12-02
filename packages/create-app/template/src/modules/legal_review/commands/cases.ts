import type { EntityManager } from '@mikro-orm/postgresql'
import { registerCommand, type CommandHandler, type CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import {
  buildChanges,
  emitCrudSideEffects,
  emitCrudUndoSideEffects,
  requireId,
} from '@open-mercato/shared/lib/commands/helpers'
import { makeCreateRedo } from '@open-mercato/shared/lib/commands/redo'
import { ensureOrganizationScope, ensureTenantScope } from '@open-mercato/shared/lib/commands/scope'
import { extractUndoPayload, reviveSnapshotDates } from '@open-mercato/shared/lib/commands/undo'
import { CrudHttpError, badRequest as badRequestError, conflict, notFound as notFoundError } from '@open-mercato/shared/lib/crud/errors'
import type { CrudEventsConfig } from '@open-mercato/shared/lib/crud/types'
import type { DataEngine } from '@open-mercato/shared/lib/data/engine'
import { findOneWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { LegalCase, LegalMatter } from '../data/entities'
import {
  legalCaseAttachDocumentSchema,
  legalCaseCreateSchema,
  legalCaseUpdateSchema,
  legalMatterStartReviewSchema,
  type LegalCaseAttachDocumentInput,
  type LegalCaseCreateInput,
  type LegalCaseUpdateInput,
  type LegalMatterStartReviewInput,
} from '../data/validators'
import { createCaseMatter } from '../lib/caseMatters'
import {
  LEGAL_CASE_ATTACH_DOCUMENT_COMMAND_ID,
  LEGAL_CASE_CREATE_COMMAND_ID,
  LEGAL_CASE_DELETE_COMMAND_ID,
  LEGAL_CASE_RESOURCE_KIND,
  LEGAL_CASE_UPDATE_COMMAND_ID,
  LEGAL_MATTER_START_REVIEW_COMMAND_ID,
} from '../lib/constants'
import { loadClientCompany, loadMeeting } from '../lib/crm'
import type { LegalReviewScope } from '../lib/release'
import { startNdaReviewRunInProcess } from '../lib/reviewRunner'
import { startNdaReviewForMatter, type StartNdaReviewResult, type StartNdaReviewRun } from '../lib/startReview'

type CaseSnapshot = {
  id: string
  tenantId: string
  organizationId: string
  reference: string
  title: string
  description: string | null
  clientCompanyId: string
  clientName: string
  responsibleUserId: string | null
  practiceArea: string
  status: string
  sourceInteractionId: string | null
  dueAt: string | null
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

type CaseUndoPayload = { before?: CaseSnapshot | null; after?: CaseSnapshot | null }

type MatterUndoPayload = { matterId: string; caseId: string; tenantId: string; organizationId: string }

const CASE_CHANGE_KEYS = [
  'reference',
  'title',
  'description',
  'clientCompanyId',
  'clientName',
  'responsibleUserId',
  'practiceArea',
  'status',
  'sourceInteractionId',
  'dueAt',
] as const

const scopedEventPayload = (ctx: { identifiers: { id: string | null; organizationId: string | null; tenantId: string | null } }) => ({
  id: ctx.identifiers.id,
  organizationId: ctx.identifiers.organizationId,
  tenantId: ctx.identifiers.tenantId,
})

export const legalCaseCrudEvents: CrudEventsConfig<LegalCase> = {
  module: 'legal_review',
  entity: 'case',
  persistent: true,
  buildPayload: scopedEventPayload,
}

export const legalMatterCrudEvents: CrudEventsConfig<LegalMatter> = {
  module: 'legal_review',
  entity: 'matter',
  persistent: true,
  buildPayload: scopedEventPayload,
}

function forkEm(ctx: CommandRuntimeContext): EntityManager {
  return (ctx.container.resolve('em') as EntityManager).fork()
}

function ensureScope(ctx: CommandRuntimeContext, scope: LegalReviewScope): void {
  ensureTenantScope(ctx, scope.tenantId)
  ensureOrganizationScope(ctx, scope.organizationId)
}

async function notFound(key: string, fallback: string): Promise<CrudHttpError> {
  const { translate } = await resolveTranslations()
  return notFoundError(translate(key, fallback))
}

async function badRequest(key: string, fallback: string): Promise<CrudHttpError> {
  const { translate } = await resolveTranslations()
  return badRequestError(translate(key, fallback))
}

export function toCaseSnapshot(entity: LegalCase): CaseSnapshot {
  return {
    id: entity.id,
    tenantId: entity.tenantId,
    organizationId: entity.organizationId,
    reference: entity.reference,
    title: entity.title,
    description: entity.description ?? null,
    clientCompanyId: entity.clientCompanyId,
    clientName: entity.clientName,
    responsibleUserId: entity.responsibleUserId ?? null,
    practiceArea: entity.practiceArea,
    status: entity.status,
    sourceInteractionId: entity.sourceInteractionId ?? null,
    dueAt: entity.dueAt ? entity.dueAt.toISOString() : null,
    createdAt: entity.createdAt.toISOString(),
    updatedAt: entity.updatedAt.toISOString(),
    deletedAt: entity.deletedAt ? entity.deletedAt.toISOString() : null,
  }
}

async function findCase(
  em: EntityManager,
  scope: LegalReviewScope,
  id: string,
  options: { includeDeleted?: boolean } = {},
): Promise<LegalCase | null> {
  return findOneWithDecryption(
    em,
    LegalCase,
    {
      id,
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      ...(options.includeDeleted ? {} : { deletedAt: null }),
    },
    undefined,
    scope,
  )
}

function scopeFromContext(ctx: CommandRuntimeContext): LegalReviewScope | null {
  const tenantId = ctx.auth?.tenantId ?? ctx.organizationScope?.tenantId ?? null
  const organizationId = ctx.selectedOrganizationId ?? ctx.auth?.orgId ?? null
  return tenantId && organizationId ? { tenantId, organizationId } : null
}

async function loadCaseSnapshot(ctx: CommandRuntimeContext, id: string): Promise<CaseSnapshot | null> {
  const scope = scopeFromContext(ctx)
  if (!scope) return null
  const entity = await findCase(forkEm(ctx), scope, id, { includeDeleted: true })
  return entity ? toCaseSnapshot(entity) : null
}

async function resolveClient(em: EntityManager, scope: LegalReviewScope, companyId: string) {
  const company = await loadClientCompany(em, scope, companyId)
  if (!company) throw await badRequest('legal_review.cases.errors.clientNotFound', 'The client company does not exist.')
  return company
}

async function assertMeeting(em: EntityManager, scope: LegalReviewScope, interactionId: string | null | undefined) {
  if (!interactionId) return
  const meeting = await loadMeeting(em, scope, interactionId)
  if (!meeting) throw await badRequest('legal_review.cases.errors.meetingNotFound', 'The source meeting does not exist.')
}

function markCase(ctx: CommandRuntimeContext, action: 'created' | 'updated' | 'deleted', entity: LegalCase, undo = false) {
  const dataEngine = ctx.container.resolve('dataEngine') as DataEngine
  const emit = undo ? emitCrudUndoSideEffects : emitCrudSideEffects
  return emit({
    dataEngine,
    action,
    entity,
    identifiers: { id: entity.id, organizationId: entity.organizationId, tenantId: entity.tenantId },
    events: legalCaseCrudEvents,
  })
}

function applySnapshot(entity: LegalCase, snapshot: CaseSnapshot): void {
  entity.reference = snapshot.reference
  entity.title = snapshot.title
  entity.description = snapshot.description
  entity.clientCompanyId = snapshot.clientCompanyId
  entity.clientName = snapshot.clientName
  entity.responsibleUserId = snapshot.responsibleUserId
  entity.practiceArea = snapshot.practiceArea
  entity.status = snapshot.status
  entity.sourceInteractionId = snapshot.sourceInteractionId
  entity.dueAt = snapshot.dueAt ? new Date(snapshot.dueAt) : null
  entity.deletedAt = snapshot.deletedAt ? new Date(snapshot.deletedAt) : null
}

export const createLegalCaseCommand: CommandHandler<LegalCaseCreateInput, { id: string; updatedAt: string }> = {
  id: LEGAL_CASE_CREATE_COMMAND_ID,
  async execute(rawInput, ctx) {
    const input = legalCaseCreateSchema.parse(rawInput)
    const scope = { tenantId: input.tenantId, organizationId: input.organizationId }
    ensureScope(ctx, scope)
    const em = forkEm(ctx)
    const client = await resolveClient(em, scope, input.clientCompanyId)
    await assertMeeting(em, scope, input.sourceInteractionId)
    const entity = em.create(LegalCase, {
      ...scope,
      reference: input.reference,
      title: input.title,
      description: input.description ?? null,
      clientCompanyId: client.id,
      clientName: client.displayName,
      responsibleUserId: input.responsibleUserId ?? null,
      practiceArea: input.practiceArea,
      status: input.status,
      sourceInteractionId: input.sourceInteractionId ?? null,
      dueAt: input.dueAt ?? null,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    em.persist(entity)
    await em.flush()
    await markCase(ctx, 'created', entity)
    return { id: entity.id, updatedAt: entity.updatedAt.toISOString() }
  },
  captureAfter: async (_input, result, ctx) => loadCaseSnapshot(ctx, result.id),
  buildLog: async ({ result, snapshots }) => {
    const after = snapshots.after as CaseSnapshot | undefined
    if (!after) return null
    const { translate } = await resolveTranslations()
    return {
      actionLabel: translate('legal_review.audit.cases.create', 'Create legal case'),
      resourceKind: LEGAL_CASE_RESOURCE_KIND,
      resourceId: result.id,
      tenantId: after.tenantId,
      organizationId: after.organizationId,
      snapshotAfter: after,
      payload: { undo: { after } satisfies CaseUndoPayload },
    }
  },
  undo: async ({ logEntry, ctx }) => {
    const after = extractUndoPayload<CaseUndoPayload>(logEntry)?.after
    if (!after) return
    ensureScope(ctx, after)
    const em = forkEm(ctx)
    const entity = await findCase(em, after, after.id)
    if (!entity) return
    entity.deletedAt = new Date()
    await em.flush()
    await markCase(ctx, 'deleted', entity, true)
  },
  redo: makeCreateRedo<LegalCase, CaseSnapshot, LegalCaseCreateInput, { id: string; updatedAt: string }>({
    entityClass: LegalCase,
    seedFromSnapshot: (snapshot) =>
      reviveSnapshotDates({ ...snapshot, deletedAt: null } as Record<string, unknown>, ['createdAt', 'updatedAt', 'dueAt']),
    findRow: async ({ em, ctx, id, snapshot }) => {
      ensureScope(ctx, snapshot)
      return findCase(em, snapshot, id, { includeDeleted: true })
    },
    buildResult: (entity) => ({ id: entity.id, updatedAt: entity.updatedAt.toISOString() }),
    events: legalCaseCrudEvents,
  }),
}

export const updateLegalCaseCommand: CommandHandler<LegalCaseUpdateInput, { id: string; updatedAt: string }> = {
  id: LEGAL_CASE_UPDATE_COMMAND_ID,
  async prepare(rawInput, ctx) {
    const input = legalCaseUpdateSchema.parse(rawInput)
    const snapshot = await loadCaseSnapshot(ctx, input.id)
    return snapshot ? { before: snapshot } : {}
  },
  async execute(rawInput, ctx) {
    const input = legalCaseUpdateSchema.parse(rawInput)
    const scope = { tenantId: input.tenantId, organizationId: input.organizationId }
    ensureScope(ctx, scope)
    const em = forkEm(ctx)
    const entity = await findCase(em, scope, input.id)
    if (!entity) throw await notFound('legal_review.cases.errors.notFound', 'Legal case not found.')
    if (input.clientCompanyId !== undefined) {
      const client = await resolveClient(em, scope, input.clientCompanyId)
      entity.clientCompanyId = client.id
      entity.clientName = client.displayName
    }
    if (input.sourceInteractionId !== undefined) {
      await assertMeeting(em, scope, input.sourceInteractionId)
      entity.sourceInteractionId = input.sourceInteractionId ?? null
    }
    if (input.reference !== undefined) entity.reference = input.reference
    if (input.title !== undefined) entity.title = input.title
    if (input.description !== undefined) entity.description = input.description ?? null
    if (input.responsibleUserId !== undefined) entity.responsibleUserId = input.responsibleUserId ?? null
    if (input.practiceArea !== undefined) entity.practiceArea = input.practiceArea
    if (input.status !== undefined) entity.status = input.status
    if (input.dueAt !== undefined) entity.dueAt = input.dueAt ?? null
    entity.updatedAt = new Date()
    await em.flush()
    await markCase(ctx, 'updated', entity)
    return { id: entity.id, updatedAt: entity.updatedAt.toISOString() }
  },
  captureAfter: async (_input, result, ctx) => loadCaseSnapshot(ctx, result.id),
  buildLog: async ({ snapshots }) => {
    const before = snapshots.before as CaseSnapshot | undefined
    const after = snapshots.after as CaseSnapshot | undefined
    if (!before) return null
    const { translate } = await resolveTranslations()
    return {
      actionLabel: translate('legal_review.audit.cases.update', 'Update legal case'),
      resourceKind: LEGAL_CASE_RESOURCE_KIND,
      resourceId: before.id,
      tenantId: before.tenantId,
      organizationId: before.organizationId,
      snapshotBefore: before,
      snapshotAfter: after ?? null,
      changes: after ? buildChanges(before, after, CASE_CHANGE_KEYS) : {},
      payload: { undo: { before, after: after ?? null } satisfies CaseUndoPayload },
    }
  },
  undo: async ({ logEntry, ctx }) => {
    const before = extractUndoPayload<CaseUndoPayload>(logEntry)?.before
    if (!before) return
    ensureScope(ctx, before)
    const em = forkEm(ctx)
    const entity = await findCase(em, before, before.id, { includeDeleted: true })
    if (!entity) return
    applySnapshot(entity, before)
    entity.updatedAt = new Date()
    await em.flush()
    await markCase(ctx, 'updated', entity, true)
  },
}

export const deleteLegalCaseCommand: CommandHandler<
  { body?: Record<string, unknown>; query?: Record<string, unknown> },
  { id: string }
> = {
  id: LEGAL_CASE_DELETE_COMMAND_ID,
  async prepare(input, ctx) {
    const id = requireId(input, '[internal] Legal case id required')
    const snapshot = await loadCaseSnapshot(ctx, id)
    return snapshot ? { before: snapshot } : {}
  },
  async execute(input, ctx) {
    const id = requireId(input, '[internal] Legal case id required')
    const scope = scopeFromContext(ctx)
    if (!scope) throw badRequestError('[internal] Tenant and organization scope are required')
    const em = forkEm(ctx)
    const entity = await findCase(em, scope, id)
    if (!entity) throw await notFound('legal_review.cases.errors.notFound', 'Legal case not found.')
    ensureScope(ctx, entity)
    entity.deletedAt = new Date()
    entity.updatedAt = new Date()
    await em.flush()
    await markCase(ctx, 'deleted', entity)
    return { id: entity.id }
  },
  buildLog: async ({ snapshots }) => {
    const before = snapshots.before as CaseSnapshot | undefined
    if (!before) return null
    const { translate } = await resolveTranslations()
    return {
      actionLabel: translate('legal_review.audit.cases.delete', 'Delete legal case'),
      resourceKind: LEGAL_CASE_RESOURCE_KIND,
      resourceId: before.id,
      tenantId: before.tenantId,
      organizationId: before.organizationId,
      snapshotBefore: before,
      payload: { undo: { before } satisfies CaseUndoPayload },
    }
  },
  undo: async ({ logEntry, ctx }) => {
    const before = extractUndoPayload<CaseUndoPayload>(logEntry)?.before
    if (!before) return
    ensureScope(ctx, before)
    const em = forkEm(ctx)
    const entity = await findCase(em, before, before.id, { includeDeleted: true })
    if (!entity) return
    applySnapshot(entity, before)
    entity.updatedAt = new Date()
    await em.flush()
    await markCase(ctx, 'created', entity, true)
  },
}

export type AttachDocumentResult = { matterId: string; caseId: string; documentId: string; updatedAt: string }

async function documentExists(em: EntityManager, scope: LegalReviewScope, documentId: string): Promise<boolean> {
  const { Document } = await import('@open-mercato/documents/modules/documents/data/entities')
  const document = await findOneWithDecryption(
    em,
    Document,
    { id: documentId, tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null },
    { fields: ['id'] },
    scope,
  )
  return Boolean(document)
}

export const attachDocumentToCaseCommand: CommandHandler<LegalCaseAttachDocumentInput, AttachDocumentResult> = {
  id: LEGAL_CASE_ATTACH_DOCUMENT_COMMAND_ID,
  async execute(rawInput, ctx) {
    const input = legalCaseAttachDocumentSchema.parse(rawInput)
    const scope = { tenantId: input.tenantId, organizationId: input.organizationId }
    ensureScope(ctx, scope)
    const em = forkEm(ctx)
    const legalCase = await findCase(em, scope, input.caseId)
    if (!legalCase) throw await notFound('legal_review.cases.errors.notFound', 'Legal case not found.')
    if (!(await documentExists(em, scope, input.documentId))) {
      throw await badRequest('legal_review.cases.errors.documentNotFound', 'The document does not exist.')
    }
    const duplicate = await em.count(LegalMatter, {
      ...scope,
      caseId: legalCase.id,
      documentId: input.documentId,
      deletedAt: null,
    })
    if (duplicate > 0) {
      const { translate } = await resolveTranslations()
      throw conflict(translate('legal_review.cases.errors.documentAlreadyAttached', 'This document is already attached to the case.'))
    }
    const matter = await createCaseMatter(em, legalCase, input, ctx.auth?.sub ?? null)
    const dataEngine = ctx.container.resolve('dataEngine') as DataEngine
    await emitCrudSideEffects({
      dataEngine,
      action: 'created',
      entity: matter,
      identifiers: { id: matter.id, organizationId: matter.organizationId, tenantId: matter.tenantId },
      events: legalMatterCrudEvents,
    })
    return { matterId: matter.id, caseId: legalCase.id, documentId: matter.documentId, updatedAt: matter.updatedAt.toISOString() }
  },
  buildLog: async ({ result, input }) => {
    const { translate } = await resolveTranslations()
    const parsed = legalCaseAttachDocumentSchema.safeParse(input)
    if (!parsed.success) return null
    return {
      actionLabel: translate('legal_review.audit.cases.attachDocument', 'Attach document to legal case'),
      resourceKind: 'legal_review.matter',
      resourceId: result.matterId,
      parentResourceKind: LEGAL_CASE_RESOURCE_KIND,
      parentResourceId: result.caseId,
      tenantId: parsed.data.tenantId,
      organizationId: parsed.data.organizationId,
      payload: {
        undo: {
          matterId: result.matterId,
          caseId: result.caseId,
          tenantId: parsed.data.tenantId,
          organizationId: parsed.data.organizationId,
        } satisfies MatterUndoPayload,
      },
    }
  },
  undo: async ({ logEntry, ctx }) => {
    const payload = extractUndoPayload<MatterUndoPayload>(logEntry)
    if (!payload) return
    ensureScope(ctx, payload)
    const em = forkEm(ctx)
    const matter = await findOneWithDecryption(
      em,
      LegalMatter,
      { id: payload.matterId, tenantId: payload.tenantId, organizationId: payload.organizationId, deletedAt: null },
      undefined,
      payload,
    )
    if (!matter) return
    matter.deletedAt = new Date()
    await em.flush()
    const dataEngine = ctx.container.resolve('dataEngine') as DataEngine
    await emitCrudUndoSideEffects({
      dataEngine,
      action: 'deleted',
      entity: matter,
      identifiers: { id: matter.id, organizationId: matter.organizationId, tenantId: matter.tenantId },
      events: legalMatterCrudEvents,
    })
  },
}

let reviewRunStarter: StartNdaReviewRun = startNdaReviewRunInProcess

/** Test seam: replaces the in-process workflow starter. */
export function setReviewRunStarterForTests(starter: StartNdaReviewRun | null): void {
  reviewRunStarter = starter ?? startNdaReviewRunInProcess
}

/**
 * Starts the AI review for one matter (a case document) on demand. Reuses
 * `startNdaReviewForMatter`, the same path the matter-created subscriber uses,
 * and moves the case to `in_review` once a run starts. Not undoable: a started
 * agent run cannot be taken back.
 */
export const startLegalMatterReviewCommand: CommandHandler<LegalMatterStartReviewInput, StartNdaReviewResult> = {
  id: LEGAL_MATTER_START_REVIEW_COMMAND_ID,
  async execute(rawInput, ctx) {
    const input = legalMatterStartReviewSchema.parse(rawInput)
    const scope = { tenantId: input.tenantId, organizationId: input.organizationId }
    ensureScope(ctx, scope)
    const em = forkEm(ctx)
    const result = await startNdaReviewForMatter(em, scope, input.matterId, reviewRunStarter, {
      initiatorUserId: ctx.auth?.sub ?? null,
    })
    if (!result.started && result.reason === 'matter_not_found') {
      throw await notFound('legal_review.matters.errors.notFound', 'Legal matter not found.')
    }
    if (result.started) {
      const matter = await findOneWithDecryption(em, LegalMatter, { id: input.matterId, ...scope }, undefined, scope)
      if (matter?.caseId) {
        const legalCase = await findCase(em, scope, matter.caseId)
        if (legalCase && (legalCase.status === 'intake' || legalCase.status === 'in_progress')) {
          legalCase.status = 'in_review'
          legalCase.updatedAt = new Date()
          await em.flush()
          await markCase(ctx, 'updated', legalCase)
        }
      }
    }
    return result
  },
}

registerCommand(createLegalCaseCommand)
registerCommand(updateLegalCaseCommand)
registerCommand(deleteLegalCaseCommand)
registerCommand(attachDocumentToCaseCommand)
registerCommand(startLegalMatterReviewCommand)
