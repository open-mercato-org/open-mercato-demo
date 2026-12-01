import { randomUUID } from 'node:crypto'
import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import { registerCommand, type CommandHandler } from '@open-mercato/shared/lib/commands'
import { withAtomicFlush } from '@open-mercato/shared/lib/commands/flush'
import { extractUndoPayload, type UndoPayload } from '@open-mercato/shared/lib/commands/undo'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { isUniqueViolation } from '@open-mercato/shared/lib/db/pg-errors'
import { findOneWithDecryption, findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import {
  DeliveryMilestoneTemplate,
  DeliveryProject,
  DeliveryProjectMember,
  DeliveryProjectMilestone,
} from '../data/entities'
import { PROJECT_RESOURCE_KIND } from '../data/constants'
import { projectFromDealSchema, type ProjectFromDealInput } from '../data/validators'
import { loadCustomerEntities, loadWonDeal } from '../lib/customersBridge'
import { planProjectFromDeal } from '../lib/dealWon'
import { resolveTemplateItems } from '../lib/milestones'
import { resolveDeliveryTeamHint } from '../lib/prospects'
import type { DeliveryScope } from '../lib/runtime'
import { findProjectByDeal } from '../lib/projectLookup'
import { emitDeliveryCrud, forkEm, parseCommandInput, resolveScope, resolveUndoScope } from './shared'
import { projectCrudEvents, projectCrudIndexer } from './projects'
import { memberCrudEvents, memberCrudIndexer } from './members'
import { milestoneCrudEvents, milestoneCrudIndexer } from './milestones'

export type ProjectFromDealResult = {
  projectId: string
  created: boolean
}

type CreatedGraph = {
  tenantId: string
  organizationId: string
  projectId: string
  memberIds: string[]
  milestoneIds: string[]
}

type GraphUndo = UndoPayload<CreatedGraph>

export { findProjectByDeal }

export async function loadDefaultTemplate(em: EntityManager, scope: DeliveryScope): Promise<DeliveryMilestoneTemplate | null> {
  const templates = await findWithDecryption(
    em,
    DeliveryMilestoneTemplate,
    { tenantId: scope.tenantId, organizationId: scope.organizationId, isDefault: true, deletedAt: null } as FilterQuery<DeliveryMilestoneTemplate>,
    { orderBy: { updatedAt: 'desc' }, limit: 1 },
    scope,
  )
  return templates[0] ?? null
}

const createProjectFromDealCommand: CommandHandler<ProjectFromDealInput, ProjectFromDealResult> = {
  id: 'delivery_projects.project.create_from_deal',
  isUndoable: true,
  async execute(rawInput, ctx) {
    const input = parseCommandInput(projectFromDealSchema, rawInput)
    const scope = resolveScope(ctx, rawInput)
    const em = forkEm(ctx)
    const existing = await findProjectByDeal(em, scope, input.dealId)
    if (existing) return { projectId: existing.id, created: false }

    const deal = await loadWonDeal(em, scope, input.dealId)
    if (!deal) throw new CrudHttpError(404, { error: 'delivery_projects.errors.dealNotFound' })
    const companyId = deal.companyIds[0] ?? null
    const [names, template, teamHint] = await Promise.all([
      loadCustomerEntities(em, scope, companyId ? [companyId] : []),
      loadDefaultTemplate(em, scope),
      resolveDeliveryTeamHint(ctx.container, { ...scope, companyId, personId: deal.personIds[0] ?? null }),
    ])
    const plan = planProjectFromDeal({
      deal,
      companyName: companyId ? names.get(companyId)?.displayName ?? null : null,
      startDate: input.startDate ?? null,
      templateItems: resolveTemplateItems(template?.items),
      teamHint,
    })

    const projectId = randomUUID()
    const project = em.create(DeliveryProject, {
      id: projectId,
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      name: plan.name,
      dealId: plan.dealId,
      customerCompanyId: plan.customerCompanyId,
      customerPersonId: plan.customerPersonId,
      ownerUserId: plan.ownerUserId,
      status: 'planned',
      startDate: plan.startDate,
      endDate: null,
      description: null,
    })
    const members = plan.members.map((member) => em.create(DeliveryProjectMember, {
      id: randomUUID(),
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      projectId,
      userId: member.userId,
      role: member.role,
    }))
    const milestones = plan.milestones.map((milestone) => em.create(DeliveryProjectMilestone, {
      id: randomUUID(),
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      projectId,
      title: milestone.title,
      sequence: milestone.sequence,
      dueDate: milestone.dueDate,
      status: 'open',
    }))

    try {
      await withAtomicFlush(em, [
        () => {
          em.persist(project)
          for (const member of members) em.persist(member)
          for (const milestone of milestones) em.persist(milestone)
        },
      ], { transaction: true, label: 'delivery_projects.project.create_from_deal' })
    } catch (err) {
      if (!isUniqueViolation(err)) throw err
      const winner = await findProjectByDeal(forkEm(ctx), scope, input.dealId)
      if (winner) return { projectId: winner.id, created: false }
      throw err
    }

    await emitDeliveryCrud(ctx, {
      action: 'created',
      entity: project,
      events: projectCrudEvents,
      indexer: projectCrudIndexer,
      resourceKind: PROJECT_RESOURCE_KIND,
    })
    for (const member of members) {
      await emitDeliveryCrud(ctx, { action: 'created', entity: member, events: memberCrudEvents, indexer: memberCrudIndexer, resourceKind: 'delivery_projects.member' })
    }
    for (const milestone of milestones) {
      await emitDeliveryCrud(ctx, { action: 'created', entity: milestone, events: milestoneCrudEvents, indexer: milestoneCrudIndexer, resourceKind: 'delivery_projects.milestone' })
    }
    return { projectId, created: true }
  },
  buildLog: async ({ result, ctx, input }) => {
    const { translate } = await resolveTranslations()
    const scope = resolveScope(ctx, input)
    let graph: CreatedGraph | null = null
    if (result.created) {
      const em = forkEm(ctx)
      const [members, milestones] = await Promise.all([
        findWithDecryption(em, DeliveryProjectMember, { projectId: result.projectId, tenantId: scope.tenantId, organizationId: scope.organizationId } as FilterQuery<DeliveryProjectMember>, {}, scope),
        findWithDecryption(em, DeliveryProjectMilestone, { projectId: result.projectId, tenantId: scope.tenantId, organizationId: scope.organizationId } as FilterQuery<DeliveryProjectMilestone>, {}, scope),
      ])
      graph = {
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
        projectId: result.projectId,
        memberIds: members.map((member) => member.id),
        milestoneIds: milestones.map((milestone) => milestone.id),
      }
    }
    return {
      actionLabel: translate('delivery_projects.audit.project.createFromDeal', 'Create project from won deal'),
      resourceKind: PROJECT_RESOURCE_KIND,
      resourceId: result.projectId,
      parentResourceKind: 'customers.deal',
      parentResourceId: input?.dealId ?? null,
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      snapshotAfter: graph,
      payload: { undo: { before: null, after: graph } satisfies GraphUndo },
    }
  },
  undo: async ({ logEntry, ctx }) => {
    const after = extractUndoPayload<GraphUndo>(logEntry)?.after
    if (!after) return
    const scope = resolveUndoScope(ctx, after)
    const em = forkEm(ctx)
    const scoped = { tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null }
    const project = await findOneWithDecryption(em, DeliveryProject, { id: after.projectId, ...scoped } as FilterQuery<DeliveryProject>, {}, scope)
    if (!project) return
    const [members, milestones] = await Promise.all([
      after.memberIds.length
        ? findWithDecryption(em, DeliveryProjectMember, { id: { $in: after.memberIds }, ...scoped } as FilterQuery<DeliveryProjectMember>, {}, scope)
        : Promise.resolve([] as DeliveryProjectMember[]),
      after.milestoneIds.length
        ? findWithDecryption(em, DeliveryProjectMilestone, { id: { $in: after.milestoneIds }, ...scoped } as FilterQuery<DeliveryProjectMilestone>, {}, scope)
        : Promise.resolve([] as DeliveryProjectMilestone[]),
    ])
    const now = new Date()
    await withAtomicFlush(em, [
      () => {
        project.deletedAt = now
        for (const member of members) member.deletedAt = now
        for (const milestone of milestones) milestone.deletedAt = now
      },
    ], { transaction: true, label: 'delivery_projects.project.create_from_deal.undo' })
    await emitDeliveryCrud(ctx, {
      action: 'deleted',
      entity: project,
      events: projectCrudEvents,
      indexer: projectCrudIndexer,
      resourceKind: PROJECT_RESOURCE_KIND,
      undo: true,
    })
  },
}

registerCommand(createProjectFromDealCommand)
