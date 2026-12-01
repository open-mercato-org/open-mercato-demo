import { registerCommand } from '@open-mercato/shared/lib/commands'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import type { CrudEventsConfig, CrudIndexerConfig } from '@open-mercato/shared/lib/crud/types'
import { DeliveryProjectMember } from '../data/entities'
import { MEMBER_ENTITY_ID, MEMBER_RESOURCE_KIND, type MemberRole } from '../data/constants'
import {
  memberCreateSchema,
  memberUpdateSchema,
  type MemberCreateInput,
  type MemberUpdateInput,
} from '../data/validators'
import { createCrudCommands } from '../lib/crudCommands'
import { findProjectRecord } from './projects'

export type MemberSnapshot = {
  id: string
  tenantId: string
  organizationId: string
  projectId: string
  userId: string
  role: MemberRole
}

export const memberCrudEvents: CrudEventsConfig<DeliveryProjectMember> = {
  module: 'delivery_projects',
  entity: 'member',
  persistent: true,
  buildPayload: (ctx) => ({
    id: ctx.identifiers.id,
    tenantId: ctx.identifiers.tenantId,
    organizationId: ctx.identifiers.organizationId,
    projectId: ctx.entity?.projectId ?? null,
    userId: ctx.entity?.userId ?? null,
    role: ctx.entity?.role ?? null,
  }),
}

export const memberCrudIndexer: CrudIndexerConfig<DeliveryProjectMember> = {
  entityType: MEMBER_ENTITY_ID,
}

function serializeMember(member: DeliveryProjectMember): MemberSnapshot {
  return {
    id: member.id,
    tenantId: member.tenantId,
    organizationId: member.organizationId,
    projectId: member.projectId,
    userId: member.userId,
    role: member.role,
  }
}

const memberCommands = createCrudCommands<DeliveryProjectMember, MemberSnapshot, MemberCreateInput, MemberUpdateInput>({
  baseId: 'delivery_projects.member',
  entityClass: DeliveryProjectMember,
  resourceKind: MEMBER_RESOURCE_KIND,
  events: memberCrudEvents,
  indexer: memberCrudIndexer,
  createSchema: memberCreateSchema,
  updateSchema: memberUpdateSchema,
  notFoundError: 'delivery_projects.errors.memberNotFound',
  conflictError: 'delivery_projects.errors.memberDuplicate',
  serialize: serializeMember,
  applySnapshot: (member, snapshot) => {
    member.projectId = snapshot.projectId
    member.userId = snapshot.userId
    member.role = snapshot.role
  },
  buildCreateData: async (input, env) => {
    const project = await findProjectRecord(env.em, input.projectId, env.scope)
    if (!project) throw new CrudHttpError(404, { error: 'delivery_projects.errors.projectNotFound' })
    return { projectId: project.id, userId: input.userId, role: input.role ?? 'member' }
  },
  applyUpdate: (member, input) => {
    member.role = input.role
  },
  audit: {
    create: ['delivery_projects.audit.member.create', 'Add project member'],
    update: ['delivery_projects.audit.member.update', 'Change project member role'],
    delete: ['delivery_projects.audit.member.delete', 'Remove project member'],
  },
})

registerCommand(memberCommands.create)
registerCommand(memberCommands.update)
registerCommand(memberCommands.remove)
