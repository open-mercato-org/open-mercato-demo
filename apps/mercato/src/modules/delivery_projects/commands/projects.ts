import { registerCommand } from '@open-mercato/shared/lib/commands'
import type { CrudEventsConfig, CrudIndexerConfig } from '@open-mercato/shared/lib/crud/types'
import { DeliveryProject } from '../data/entities'
import { PROJECT_ENTITY_ID, PROJECT_RESOURCE_KIND, type ProjectStatus } from '../data/constants'
import {
  projectCreateSchema,
  projectUpdateSchema,
  type ProjectCreateInput,
  type ProjectUpdateInput,
} from '../data/validators'
import { createCrudCommands } from '../lib/crudCommands'
import { toDateOnly } from '../lib/milestones'

export type ProjectSnapshot = {
  id: string
  tenantId: string
  organizationId: string
  name: string
  dealId: string | null
  customerCompanyId: string | null
  customerPersonId: string | null
  ownerUserId: string | null
  status: ProjectStatus
  startDate: string | null
  endDate: string | null
  description: string | null
}

export const projectCrudEvents: CrudEventsConfig<DeliveryProject> = {
  module: 'delivery_projects',
  entity: 'project',
  persistent: true,
  buildPayload: (ctx) => ({
    id: ctx.identifiers.id,
    tenantId: ctx.identifiers.tenantId,
    organizationId: ctx.identifiers.organizationId,
    dealId: ctx.entity?.dealId ?? null,
    customerCompanyId: ctx.entity?.customerCompanyId ?? null,
    ownerUserId: ctx.entity?.ownerUserId ?? null,
    status: ctx.entity?.status ?? null,
  }),
}

export const projectCrudIndexer: CrudIndexerConfig<DeliveryProject> = {
  entityType: PROJECT_ENTITY_ID,
}

export function serializeProject(project: DeliveryProject): ProjectSnapshot {
  return {
    id: project.id,
    tenantId: project.tenantId,
    organizationId: project.organizationId,
    name: project.name,
    dealId: project.dealId ?? null,
    customerCompanyId: project.customerCompanyId ?? null,
    customerPersonId: project.customerPersonId ?? null,
    ownerUserId: project.ownerUserId ?? null,
    status: project.status,
    startDate: toDateOnly(project.startDate),
    endDate: toDateOnly(project.endDate),
    description: project.description ?? null,
  }
}

function applyProjectSnapshot(project: DeliveryProject, snapshot: ProjectSnapshot): void {
  project.name = snapshot.name
  project.dealId = snapshot.dealId
  project.customerCompanyId = snapshot.customerCompanyId
  project.customerPersonId = snapshot.customerPersonId
  project.ownerUserId = snapshot.ownerUserId
  project.status = snapshot.status
  project.startDate = snapshot.startDate
  project.endDate = snapshot.endDate
  project.description = snapshot.description
}

const projectCommands = createCrudCommands<DeliveryProject, ProjectSnapshot, ProjectCreateInput, ProjectUpdateInput>({
  baseId: 'delivery_projects.project',
  entityClass: DeliveryProject,
  resourceKind: PROJECT_RESOURCE_KIND,
  events: projectCrudEvents,
  indexer: projectCrudIndexer,
  createSchema: projectCreateSchema,
  updateSchema: projectUpdateSchema,
  notFoundError: 'delivery_projects.errors.projectNotFound',
  conflictError: 'delivery_projects.errors.projectDealTaken',
  serialize: serializeProject,
  applySnapshot: applyProjectSnapshot,
  buildCreateData: (input) => ({
    name: input.name,
    dealId: input.dealId ?? null,
    customerCompanyId: input.customerCompanyId ?? null,
    customerPersonId: input.customerPersonId ?? null,
    ownerUserId: input.ownerUserId ?? null,
    status: input.status ?? 'planned',
    startDate: input.startDate ?? null,
    endDate: input.endDate ?? null,
    description: input.description ?? null,
  }),
  applyUpdate: (project, input) => {
    if (input.name !== undefined) project.name = input.name
    if (input.dealId !== undefined) project.dealId = input.dealId ?? null
    if (input.customerCompanyId !== undefined) project.customerCompanyId = input.customerCompanyId ?? null
    if (input.customerPersonId !== undefined) project.customerPersonId = input.customerPersonId ?? null
    if (input.ownerUserId !== undefined) project.ownerUserId = input.ownerUserId ?? null
    if (input.status !== undefined) project.status = input.status
    if (input.startDate !== undefined) project.startDate = input.startDate ?? null
    if (input.endDate !== undefined) project.endDate = input.endDate ?? null
    if (input.description !== undefined) project.description = input.description ?? null
  },
  audit: {
    create: ['delivery_projects.audit.project.create', 'Create project'],
    update: ['delivery_projects.audit.project.update', 'Update project'],
    delete: ['delivery_projects.audit.project.delete', 'Delete project'],
  },
})

export const findProjectRecord = projectCommands.findRecord
export const requireProjectRecord = projectCommands.requireRecord

registerCommand(projectCommands.create)
registerCommand(projectCommands.update)
registerCommand(projectCommands.remove)
