import type { AwilixContainer } from 'awilix'
import { nordisDemoSettingsSchema, type NordisDemoSettings } from '../data/validators'
import { NORDIS_DEMO_MODULE_ID } from './constants'

export const NORDIS_SETTINGS_CONFIG_KEY = 'demo_settings'

type ModuleConfigReader = {
  getValue: (moduleId: string, name: string, options?: { scope?: { tenantId?: string | null } }) => Promise<unknown>
  setValue: (moduleId: string, name: string, value: unknown, scope?: { tenantId?: string | null }) => Promise<unknown>
}

function resolveConfigService(container: Pick<AwilixContainer, 'resolve'>): ModuleConfigReader | null {
  try {
    return container.resolve<ModuleConfigReader>('moduleConfigService')
  } catch {
    return null
  }
}

export function parseNordisDemoSettings(value: unknown): NordisDemoSettings {
  const parsed = nordisDemoSettingsSchema.safeParse(value && typeof value === 'object' ? value : {})
  return parsed.success ? parsed.data : nordisDemoSettingsSchema.parse({})
}

export async function readNordisDemoSettings(
  container: Pick<AwilixContainer, 'resolve'>,
  tenantId: string,
): Promise<NordisDemoSettings> {
  const service = resolveConfigService(container)
  if (!service) return parseNordisDemoSettings({})
  const value = await service.getValue(NORDIS_DEMO_MODULE_ID, NORDIS_SETTINGS_CONFIG_KEY, { scope: { tenantId } })
  return parseNordisDemoSettings(value)
}

export async function writeNordisDemoSettings(
  container: Pick<AwilixContainer, 'resolve'>,
  tenantId: string,
  patch: Partial<NordisDemoSettings>,
): Promise<NordisDemoSettings> {
  const service = resolveConfigService(container)
  if (!service) throw new Error('[internal] moduleConfigService is unavailable')
  const current = await readNordisDemoSettings(container, tenantId)
  const next = nordisDemoSettingsSchema.parse({ ...current, ...patch })
  await service.setValue(NORDIS_DEMO_MODULE_ID, NORDIS_SETTINGS_CONFIG_KEY, next, { tenantId })
  return next
}
