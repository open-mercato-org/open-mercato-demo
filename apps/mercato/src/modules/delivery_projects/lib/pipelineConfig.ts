import type { ModuleConfigService } from '@open-mercato/core/modules/configs/lib/module-config-service'
import { MODULE_ID, PIPELINE_CONFIG_PREFIX } from '../data/constants'
import { pipelineConfigSchema, type PipelineConfig } from '../data/validators'
import { tryResolve, type DeliveryScope, type Resolver } from './runtime'

export function pipelineConfigName(organizationId: string): string {
  return `${PIPELINE_CONFIG_PREFIX}:${organizationId}`
}

export function parsePipelineConfig(value: unknown): PipelineConfig | null {
  const parsed = pipelineConfigSchema.safeParse(value)
  return parsed.success ? parsed.data : null
}

export async function loadPipelineConfig(container: Resolver, scope: DeliveryScope): Promise<PipelineConfig | null> {
  const service = tryResolve<ModuleConfigService>(container, 'moduleConfigService')
  if (!service) return null
  const value = await service.getValue<unknown>(MODULE_ID, pipelineConfigName(scope.organizationId), {
    scope: { tenantId: scope.tenantId, organizationId: scope.organizationId },
  })
  return parsePipelineConfig(value)
}

export async function savePipelineConfig(container: Resolver, scope: DeliveryScope, config: PipelineConfig): Promise<boolean> {
  const service = tryResolve<ModuleConfigService>(container, 'moduleConfigService')
  if (!service) return false
  await service.setValue(MODULE_ID, pipelineConfigName(scope.organizationId), pipelineConfigSchema.parse(config), {
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
  })
  return true
}
