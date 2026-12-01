import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import { findOneWithDecryption, findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { DeliveryProject, DeliveryProjectMember, DeliveryProjectMilestone } from '../data/entities'
import { computeMilestoneProgress, toDateOnly, type MilestoneProgress } from './milestones'
import type { DeliveryScope } from './runtime'

export type ProjectSummary = {
  id: string
  name: string
  status: string
  dealId: string | null
  customerCompanyId: string | null
  customerPersonId: string | null
  ownerUserId: string | null
  startDate: string | null
  endDate: string | null
  progress: MilestoneProgress
  updatedAt: string
}

export type ProjectDetails = ProjectSummary & {
  description: string | null
  members: Array<{ id: string; userId: string; role: string }>
  milestones: Array<{
    id: string
    title: string
    sequence: number
    dueDate: string | null
    status: string
    completedAt: string | null
    completedByUserId: string | null
    updatedAt: string
  }>
}

export type ProjectListFilters = {
  status?: string | null
  customerCompanyId?: string | null
  dealId?: string | null
  limit?: number
}

export type DeliveryProjectsService = {
  listProjects: (scope: DeliveryScope, filters?: ProjectListFilters) => Promise<ProjectSummary[]>
  getProject: (scope: DeliveryScope, projectId: string) => Promise<ProjectDetails | null>
  getMilestone: (scope: DeliveryScope, milestoneId: string) => Promise<DeliveryProjectMilestone | null>
}

const MAX_LIST = 50

function toSummary(project: DeliveryProject, progress: MilestoneProgress): ProjectSummary {
  return {
    id: project.id,
    name: project.name,
    status: project.status,
    dealId: project.dealId ?? null,
    customerCompanyId: project.customerCompanyId ?? null,
    customerPersonId: project.customerPersonId ?? null,
    ownerUserId: project.ownerUserId ?? null,
    startDate: toDateOnly(project.startDate),
    endDate: toDateOnly(project.endDate),
    progress,
    updatedAt: project.updatedAt.toISOString(),
  }
}

export async function loadMilestoneStatuses(
  em: EntityManager,
  scope: DeliveryScope,
  projectIds: string[],
): Promise<Map<string, MilestoneProgress>> {
  const result = new Map<string, MilestoneProgress>()
  if (projectIds.length === 0) return result
  const milestones = await findWithDecryption(
    em,
    DeliveryProjectMilestone,
    { projectId: { $in: projectIds }, tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null } as FilterQuery<DeliveryProjectMilestone>,
    { fields: ['id', 'projectId', 'status'] },
    scope,
  )
  const grouped = new Map<string, string[]>()
  for (const milestone of milestones) {
    const list = grouped.get(milestone.projectId) ?? []
    list.push(milestone.status)
    grouped.set(milestone.projectId, list)
  }
  for (const projectId of projectIds) {
    result.set(projectId, computeMilestoneProgress(grouped.get(projectId) ?? []))
  }
  return result
}

export function createDeliveryProjectsService(em: EntityManager): DeliveryProjectsService {
  const fork = () => em.fork()
  return {
    async listProjects(scope, filters = {}) {
      const local = fork()
      const where: Record<string, unknown> = { tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null }
      if (filters.status) where.status = filters.status
      if (filters.customerCompanyId) where.customerCompanyId = filters.customerCompanyId
      if (filters.dealId) where.dealId = filters.dealId
      const projects = await findWithDecryption(
        local,
        DeliveryProject,
        where as FilterQuery<DeliveryProject>,
        { orderBy: { updatedAt: 'desc' }, limit: Math.min(Math.max(filters.limit ?? 20, 1), MAX_LIST) },
        scope,
      )
      const progress = await loadMilestoneStatuses(local, scope, projects.map((project) => project.id))
      return projects.map((project) => toSummary(project, progress.get(project.id) ?? computeMilestoneProgress([])))
    },
    async getProject(scope, projectId) {
      const local = fork()
      const project = await findOneWithDecryption(
        local,
        DeliveryProject,
        { id: projectId, tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null } as FilterQuery<DeliveryProject>,
        {},
        scope,
      )
      if (!project) return null
      const scoped = { projectId, tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null }
      const [members, milestones] = await Promise.all([
        findWithDecryption(local, DeliveryProjectMember, scoped as FilterQuery<DeliveryProjectMember>, { orderBy: { createdAt: 'asc' } }, scope),
        findWithDecryption(local, DeliveryProjectMilestone, scoped as FilterQuery<DeliveryProjectMilestone>, { orderBy: { sequence: 'asc' } }, scope),
      ])
      return {
        ...toSummary(project, computeMilestoneProgress(milestones.map((milestone) => milestone.status))),
        description: project.description ?? null,
        members: members.map((member) => ({ id: member.id, userId: member.userId, role: member.role })),
        milestones: milestones.map((milestone) => ({
          id: milestone.id,
          title: milestone.title,
          sequence: milestone.sequence,
          dueDate: toDateOnly(milestone.dueDate),
          status: milestone.status,
          completedAt: milestone.completedAt ? milestone.completedAt.toISOString() : null,
          completedByUserId: milestone.completedByUserId ?? null,
          updatedAt: milestone.updatedAt.toISOString(),
        })),
      }
    },
    async getMilestone(scope, milestoneId) {
      return findOneWithDecryption(
        fork(),
        DeliveryProjectMilestone,
        { id: milestoneId, tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null } as FilterQuery<DeliveryProjectMilestone>,
        {},
        scope,
      )
    },
  }
}
