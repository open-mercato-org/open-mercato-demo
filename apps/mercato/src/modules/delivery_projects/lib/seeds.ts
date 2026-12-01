import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import { findOneWithDecryption, findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { CustomerPipeline, CustomerPipelineStage } from '@open-mercato/core/modules/customers/data/entities'
import { DeliveryMilestoneTemplate } from '../data/entities'
import {
  BIZDEV_LEAD_STAGE_LABEL,
  BIZDEV_PIPELINE_NAME,
  BIZDEV_STAGE_LABELS,
  DEFAULT_TEMPLATE_ITEMS,
  DEFAULT_TEMPLATE_NAME,
  LIFECYCLE_CUSTOMER,
  LIFECYCLE_DICTIONARY_KIND,
  LIFECYCLE_OPPORTUNITY,
} from '../data/constants'
import type { PipelineConfig } from '../data/validators'
import { loadPipelineConfig, savePipelineConfig } from './pipelineConfig'
import { buildSystemCommandContext, executeCommand, type DeliveryScope, type Resolver } from './runtime'

const LIFECYCLE_ENTRIES = [
  { value: LIFECYCLE_OPPORTUNITY, label: 'Opportunity', color: '#38bdf8', icon: 'lucide:target' },
  { value: LIFECYCLE_CUSTOMER, label: 'Customer', color: '#22c55e', icon: 'lucide:handshake' },
]

export type BizdevPipelineInfo = PipelineConfig & {
  stages: Array<{ id: string; label: string; order: number }>
}

function forkEm(container: Resolver): EntityManager {
  return container.resolve<EntityManager>('em').fork()
}

export async function ensureLifecycleDictionary(container: Resolver, scope: DeliveryScope): Promise<void> {
  const ctx = buildSystemCommandContext(container, scope)
  for (const entry of LIFECYCLE_ENTRIES) {
    await executeCommand(ctx, 'customers.dictionaryEntries.create', {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      kind: LIFECYCLE_DICTIONARY_KIND,
      value: entry.value,
      label: entry.label,
      color: entry.color,
      icon: entry.icon,
    })
  }
}

async function findPipeline(em: EntityManager, scope: DeliveryScope, where: Record<string, unknown>): Promise<CustomerPipeline | null> {
  return findOneWithDecryption(
    em,
    CustomerPipeline,
    { ...where, tenantId: scope.tenantId, organizationId: scope.organizationId } as FilterQuery<CustomerPipeline>,
    {},
    scope,
  )
}

async function loadStages(em: EntityManager, scope: DeliveryScope, pipelineId: string): Promise<CustomerPipelineStage[]> {
  return findWithDecryption(
    em,
    CustomerPipelineStage,
    { pipelineId, tenantId: scope.tenantId, organizationId: scope.organizationId } as FilterQuery<CustomerPipelineStage>,
    { orderBy: { order: 'asc' } },
    scope,
  )
}

export async function ensureBizdevPipeline(container: Resolver, scope: DeliveryScope): Promise<BizdevPipelineInfo> {
  const ctx = buildSystemCommandContext(container, scope)
  const config = await loadPipelineConfig(container, scope)
  let pipeline = config ? await findPipeline(forkEm(container), scope, { id: config.pipelineId }) : null
  if (!pipeline) pipeline = await findPipeline(forkEm(container), scope, { name: BIZDEV_PIPELINE_NAME })
  let pipelineId = pipeline?.id ?? null
  if (!pipelineId) {
    const created = await executeCommand<Record<string, unknown>, { pipelineId: string }>(ctx, 'customers.pipelines.create', {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      name: BIZDEV_PIPELINE_NAME,
      isDefault: false,
    })
    pipelineId = created.pipelineId
  }

  const existing = await loadStages(forkEm(container), scope, pipelineId)
  const existingLabels = new Set(existing.map((stage) => stage.label.trim().toLowerCase()))
  for (const [index, label] of BIZDEV_STAGE_LABELS.entries()) {
    if (existingLabels.has(label.toLowerCase())) continue
    await executeCommand(ctx, 'customers.pipeline-stages.create', {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      pipelineId,
      label,
      order: index,
    })
  }

  const stages = await loadStages(forkEm(container), scope, pipelineId)
  const leadStage = stages.find((stage) => stage.label.trim().toLowerCase() === BIZDEV_LEAD_STAGE_LABEL.toLowerCase())
  if (!leadStage) throw new Error('[internal] BizDev lead stage missing after seeding')
  const next: PipelineConfig = { pipelineId, leadStageId: leadStage.id }
  if (!config || config.pipelineId !== next.pipelineId || config.leadStageId !== next.leadStageId) {
    await savePipelineConfig(container, scope, next)
  }
  return {
    ...next,
    stages: stages.map((stage) => ({ id: stage.id, label: stage.label, order: stage.order })),
  }
}

export async function ensureDefaultTemplate(container: Resolver, scope: DeliveryScope): Promise<string> {
  const existing = await findOneWithDecryption(
    forkEm(container),
    DeliveryMilestoneTemplate,
    { tenantId: scope.tenantId, organizationId: scope.organizationId, isDefault: true, deletedAt: null } as FilterQuery<DeliveryMilestoneTemplate>,
    {},
    scope,
  )
  if (existing) return existing.id
  const ctx = buildSystemCommandContext(container, scope)
  const created = await executeCommand<Record<string, unknown>, { id: string }>(ctx, 'delivery_projects.template.create', {
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    name: DEFAULT_TEMPLATE_NAME,
    isDefault: true,
    items: DEFAULT_TEMPLATE_ITEMS.map((item) => ({ ...item })),
  })
  return created.id
}

export async function seedDeliveryProjectsDemo(container: Resolver, scope: DeliveryScope) {
  await ensureLifecycleDictionary(container, scope)
  const pipeline = await ensureBizdevPipeline(container, scope)
  const templateId = await ensureDefaultTemplate(container, scope)
  return { pipelineId: pipeline.pipelineId, leadStageId: pipeline.leadStageId, templateId }
}
