import type { FilterQuery } from '@mikro-orm/postgresql'
import { registerCommand } from '@open-mercato/shared/lib/commands'
import type { CrudEventsConfig, CrudIndexerConfig } from '@open-mercato/shared/lib/crud/types'
import { DeliveryMilestoneTemplate, type MilestoneTemplateItem } from '../data/entities'
import { TEMPLATE_ENTITY_ID, TEMPLATE_RESOURCE_KIND } from '../data/constants'
import {
  templateCreateSchema,
  templateUpdateSchema,
  type TemplateCreateInput,
  type TemplateItemInput,
  type TemplateUpdateInput,
} from '../data/validators'
import { createCrudCommands, type CommandEnv } from '../lib/crudCommands'

export type TemplateSnapshot = {
  id: string
  tenantId: string
  organizationId: string
  name: string
  isDefault: boolean
  items: MilestoneTemplateItem[]
}

export const templateCrudEvents: CrudEventsConfig<DeliveryMilestoneTemplate> = {
  module: 'delivery_projects',
  entity: 'template',
  persistent: false,
}

export const templateCrudIndexer: CrudIndexerConfig<DeliveryMilestoneTemplate> = {
  entityType: TEMPLATE_ENTITY_ID,
}

export function normalizeTemplateItems(items: ReadonlyArray<TemplateItemInput>): MilestoneTemplateItem[] {
  return [...items]
    .sort((left, right) => left.sequence - right.sequence || left.offsetDays - right.offsetDays)
    .map((item) => ({ title: item.title, offsetDays: item.offsetDays, sequence: item.sequence }))
}

function serializeTemplate(template: DeliveryMilestoneTemplate): TemplateSnapshot {
  return {
    id: template.id,
    tenantId: template.tenantId,
    organizationId: template.organizationId,
    name: template.name,
    isDefault: template.isDefault,
    items: Array.isArray(template.items) ? template.items.map((item) => ({ ...item })) : [],
  }
}

async function clearOtherDefaults(template: DeliveryMilestoneTemplate, env: CommandEnv): Promise<void> {
  if (!template.isDefault) return
  await env.em.nativeUpdate(
    DeliveryMilestoneTemplate,
    {
      tenantId: env.scope.tenantId,
      organizationId: env.scope.organizationId,
      isDefault: true,
      id: { $ne: template.id },
    } as FilterQuery<DeliveryMilestoneTemplate>,
    { isDefault: false, updatedAt: new Date() },
  )
}

const templateCommands = createCrudCommands<DeliveryMilestoneTemplate, TemplateSnapshot, TemplateCreateInput, TemplateUpdateInput>({
  baseId: 'delivery_projects.template',
  entityClass: DeliveryMilestoneTemplate,
  resourceKind: TEMPLATE_RESOURCE_KIND,
  events: templateCrudEvents,
  indexer: templateCrudIndexer,
  createSchema: templateCreateSchema,
  updateSchema: templateUpdateSchema,
  notFoundError: 'delivery_projects.errors.templateNotFound',
  serialize: serializeTemplate,
  applySnapshot: (template, snapshot) => {
    template.name = snapshot.name
    template.isDefault = snapshot.isDefault
    template.items = snapshot.items.map((item) => ({ ...item }))
  },
  buildCreateData: (input) => ({
    name: input.name,
    isDefault: input.isDefault ?? false,
    items: normalizeTemplateItems(input.items),
  }),
  applyUpdate: (template, input) => {
    if (input.name !== undefined) template.name = input.name
    if (input.isDefault !== undefined) template.isDefault = input.isDefault
    if (input.items !== undefined) template.items = normalizeTemplateItems(input.items)
  },
  afterWrite: clearOtherDefaults,
  audit: {
    create: ['delivery_projects.audit.template.create', 'Create milestone template'],
    update: ['delivery_projects.audit.template.update', 'Update milestone template'],
    delete: ['delivery_projects.audit.template.delete', 'Delete milestone template'],
  },
})

registerCommand(templateCommands.create)
registerCommand(templateCommands.update)
registerCommand(templateCommands.remove)
