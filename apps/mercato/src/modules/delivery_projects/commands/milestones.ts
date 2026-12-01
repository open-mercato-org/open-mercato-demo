import { registerCommand, type CommandHandler, type CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { withAtomicFlush } from '@open-mercato/shared/lib/commands/flush'
import { extractUndoPayload, type UndoPayload } from '@open-mercato/shared/lib/commands/undo'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import type { CrudEventsConfig, CrudIndexerConfig } from '@open-mercato/shared/lib/crud/types'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { DeliveryProjectMilestone } from '../data/entities'
import { MILESTONE_ENTITY_ID, MILESTONE_RESOURCE_KIND, type MilestoneStatus } from '../data/constants'
import {
  idSchema,
  milestoneCreateSchema,
  milestoneUpdateSchema,
  type IdInput,
  type MilestoneCreateInput,
  type MilestoneUpdateInput,
} from '../data/validators'
import { createCrudCommands } from '../lib/crudCommands'
import { toDateOnly } from '../lib/milestones'
import { emitDeliveryEvent } from '../events'
import {
  emitDeliveryCrud,
  enforceOptimisticLock,
  forkEm,
  parseCommandInput,
  resolveScope,
  resolveUndoScope,
  toDateOrNull,
  toIso,
} from './shared'
import { findProjectRecord } from './projects'

export type MilestoneSnapshot = {
  id: string
  tenantId: string
  organizationId: string
  projectId: string
  title: string
  sequence: number
  dueDate: string | null
  status: MilestoneStatus
  completedAt: string | null
  completedByUserId: string | null
}

export const milestoneCrudEvents: CrudEventsConfig<DeliveryProjectMilestone> = {
  module: 'delivery_projects',
  entity: 'milestone',
  persistent: true,
  buildPayload: (ctx) => ({
    id: ctx.identifiers.id,
    tenantId: ctx.identifiers.tenantId,
    organizationId: ctx.identifiers.organizationId,
    projectId: ctx.entity?.projectId ?? null,
    status: ctx.entity?.status ?? null,
  }),
}

export const milestoneCrudIndexer: CrudIndexerConfig<DeliveryProjectMilestone> = {
  entityType: MILESTONE_ENTITY_ID,
}

export function serializeMilestone(milestone: DeliveryProjectMilestone): MilestoneSnapshot {
  return {
    id: milestone.id,
    tenantId: milestone.tenantId,
    organizationId: milestone.organizationId,
    projectId: milestone.projectId,
    title: milestone.title,
    sequence: milestone.sequence,
    dueDate: toDateOnly(milestone.dueDate),
    status: milestone.status,
    completedAt: toIso(milestone.completedAt),
    completedByUserId: milestone.completedByUserId ?? null,
  }
}

function applyMilestoneSnapshot(milestone: DeliveryProjectMilestone, snapshot: MilestoneSnapshot): void {
  milestone.projectId = snapshot.projectId
  milestone.title = snapshot.title
  milestone.sequence = snapshot.sequence
  milestone.dueDate = snapshot.dueDate
  milestone.status = snapshot.status
  milestone.completedAt = toDateOrNull(snapshot.completedAt)
  milestone.completedByUserId = snapshot.completedByUserId
}

function applyStatus(milestone: DeliveryProjectMilestone, status: MilestoneStatus, actorUserId: string | null): void {
  if (milestone.status === status) return
  milestone.status = status
  if (status === 'done') {
    milestone.completedAt = new Date()
    milestone.completedByUserId = actorUserId
    return
  }
  milestone.completedAt = null
  milestone.completedByUserId = null
}

const milestoneCommands = createCrudCommands<DeliveryProjectMilestone, MilestoneSnapshot, MilestoneCreateInput, MilestoneUpdateInput>({
  baseId: 'delivery_projects.milestone',
  entityClass: DeliveryProjectMilestone,
  resourceKind: MILESTONE_RESOURCE_KIND,
  events: milestoneCrudEvents,
  indexer: milestoneCrudIndexer,
  createSchema: milestoneCreateSchema,
  updateSchema: milestoneUpdateSchema,
  notFoundError: 'delivery_projects.errors.milestoneNotFound',
  serialize: serializeMilestone,
  applySnapshot: applyMilestoneSnapshot,
  buildCreateData: async (input, env) => {
    const project = await findProjectRecord(env.em, input.projectId, env.scope)
    if (!project) throw new CrudHttpError(404, { error: 'delivery_projects.errors.projectNotFound' })
    const status = input.status ?? 'open'
    return {
      projectId: project.id,
      title: input.title,
      sequence: input.sequence ?? 0,
      dueDate: input.dueDate ?? null,
      status,
      completedAt: status === 'done' ? new Date() : null,
      completedByUserId: status === 'done' ? env.ctx.auth?.sub ?? null : null,
    }
  },
  applyUpdate: (milestone, input, env) => {
    if (input.title !== undefined) milestone.title = input.title
    if (input.sequence !== undefined) milestone.sequence = input.sequence
    if (input.dueDate !== undefined) milestone.dueDate = input.dueDate ?? null
    if (input.status !== undefined) applyStatus(milestone, input.status, env.ctx.auth?.sub ?? null)
  },
  audit: {
    create: ['delivery_projects.audit.milestone.create', 'Add milestone'],
    update: ['delivery_projects.audit.milestone.update', 'Update milestone'],
    delete: ['delivery_projects.audit.milestone.delete', 'Delete milestone'],
  },
})

export const findMilestoneRecord = milestoneCommands.findRecord

type MilestoneUndo = UndoPayload<MilestoneSnapshot>

function createTransitionCommand(
  id: 'delivery_projects.milestone.complete' | 'delivery_projects.milestone.reopen',
  target: MilestoneStatus,
  label: [string, string],
): CommandHandler<IdInput, { id: string; status: MilestoneStatus }> {
  async function snapshotOf(ctx: CommandRuntimeContext, milestoneId: string, hints?: unknown): Promise<MilestoneSnapshot | null> {
    const scope = resolveScope(ctx, hints)
    const record = await milestoneCommands.findRecord(forkEm(ctx), milestoneId, scope)
    return record ? serializeMilestone(record) : null
  }
  return {
    id,
    isUndoable: true,
    prepare: async (rawInput, ctx) => {
      const input = parseCommandInput(idSchema, rawInput)
      return { before: await snapshotOf(ctx, input.id, rawInput) }
    },
    async execute(rawInput, ctx) {
      const input = parseCommandInput(idSchema, rawInput)
      const scope = resolveScope(ctx, rawInput)
      const em = forkEm(ctx)
      const milestone = await milestoneCommands.requireRecord(em, input.id, scope)
      await enforceOptimisticLock(ctx, milestone, MILESTONE_RESOURCE_KIND)
      if (milestone.status === target) return { id: milestone.id, status: milestone.status }
      await withAtomicFlush(em, [
        () => {
          applyStatus(milestone, target, ctx.auth?.sub ?? null)
          milestone.updatedAt = new Date()
        },
      ], { transaction: true, label: id })
      await emitDeliveryCrud(ctx, {
        action: 'updated',
        entity: milestone,
        events: milestoneCrudEvents,
        indexer: milestoneCrudIndexer,
        resourceKind: MILESTONE_RESOURCE_KIND,
      })
      await emitDeliveryEvent(
        target === 'done' ? 'delivery_projects.milestone.completed' : 'delivery_projects.milestone.reopened',
        {
          id: milestone.id,
          projectId: milestone.projectId,
          tenantId: milestone.tenantId,
          organizationId: milestone.organizationId,
          actorUserId: ctx.auth?.sub ?? null,
        },
        { persistent: true, tenantId: milestone.tenantId, organizationId: milestone.organizationId },
      )
      return { id: milestone.id, status: milestone.status }
    },
    captureAfter: async (rawInput, result, ctx) => snapshotOf(ctx, result.id, rawInput),
    buildLog: async ({ result, snapshots }) => {
      const { translate } = await resolveTranslations()
      const before = (snapshots.before as MilestoneSnapshot | null | undefined) ?? null
      const after = (snapshots.after as MilestoneSnapshot | null | undefined) ?? null
      return {
        actionLabel: translate(label[0], label[1]),
        resourceKind: MILESTONE_RESOURCE_KIND,
        resourceId: result.id,
        parentResourceKind: 'delivery_projects.project',
        parentResourceId: after?.projectId ?? before?.projectId ?? null,
        tenantId: after?.tenantId ?? before?.tenantId ?? null,
        organizationId: after?.organizationId ?? before?.organizationId ?? null,
        snapshotBefore: before,
        snapshotAfter: after,
        payload: { undo: { before, after } satisfies MilestoneUndo },
      }
    },
    undo: async ({ logEntry, ctx }) => {
      const before = extractUndoPayload<MilestoneUndo>(logEntry)?.before
      if (!before) return
      const scope = resolveUndoScope(ctx, before)
      const em = forkEm(ctx)
      const milestone = await milestoneCommands.requireRecord(em, before.id, scope)
      await withAtomicFlush(em, [
        () => {
          applyMilestoneSnapshot(milestone, before)
          milestone.updatedAt = new Date()
        },
      ], { transaction: true, label: `${id}.undo` })
      await emitDeliveryCrud(ctx, {
        action: 'updated',
        entity: milestone,
        events: milestoneCrudEvents,
        indexer: milestoneCrudIndexer,
        resourceKind: MILESTONE_RESOURCE_KIND,
        undo: true,
      })
    },
  }
}

registerCommand(milestoneCommands.create)
registerCommand(milestoneCommands.update)
registerCommand(milestoneCommands.remove)
registerCommand(createTransitionCommand('delivery_projects.milestone.complete', 'done', ['delivery_projects.audit.milestone.complete', 'Complete milestone']))
registerCommand(createTransitionCommand('delivery_projects.milestone.reopen', 'open', ['delivery_projects.audit.milestone.reopen', 'Reopen milestone']))
