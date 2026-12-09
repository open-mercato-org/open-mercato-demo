import type { AwilixContainer } from 'awilix'
import { selenaDemoSettingsSchema, type SelenaDemoSettings } from '../data/validators'
import { SELENA_DEMO_MODULE_ID } from './constants'

export const SELENA_SETTINGS_CONFIG_KEY = 'demo_settings'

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

export function parseSelenaDemoSettings(value: unknown): SelenaDemoSettings {
  const parsed = selenaDemoSettingsSchema.safeParse(value && typeof value === 'object' ? value : {})
  return parsed.success ? parsed.data : selenaDemoSettingsSchema.parse({})
}

export async function readSelenaDemoSettings(
  container: Pick<AwilixContainer, 'resolve'>,
  tenantId: string,
): Promise<SelenaDemoSettings> {
  const service = resolveConfigService(container)
  if (!service) return parseSelenaDemoSettings({})
  const value = await service.getValue(SELENA_DEMO_MODULE_ID, SELENA_SETTINGS_CONFIG_KEY, { scope: { tenantId } })
  return parseSelenaDemoSettings(value)
}

export async function writeSelenaDemoSettings(
  container: Pick<AwilixContainer, 'resolve'>,
  tenantId: string,
  patch: Partial<SelenaDemoSettings>,
): Promise<SelenaDemoSettings> {
  const service = resolveConfigService(container)
  if (!service) throw new Error('[internal] moduleConfigService is unavailable')
  const current = await readSelenaDemoSettings(container, tenantId)
  const next = selenaDemoSettingsSchema.parse({ ...current, ...patch })
  await service.setValue(SELENA_DEMO_MODULE_ID, SELENA_SETTINGS_CONFIG_KEY, next, { tenantId })
  return next
}
