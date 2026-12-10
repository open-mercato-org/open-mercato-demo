import { LOT_ALERT_DECISION_KEYS, selenaDemoSettingsSchema, type LotAlertDecisionKey, type SelenaDemoSettings } from '../data/validators'
import type { SelenaApprovalVerdict } from './approve'

export const SETTING_KEYS = Object.keys(selenaDemoSettingsSchema.shape) as Array<keyof SelenaDemoSettings>

export function parseSettingAssignments(argv: readonly string[]): Partial<SelenaDemoSettings> | null {
  const patch: Record<string, unknown> = {}
  for (const entry of argv) {
    const [key, raw] = entry.split('=')
    if (!key || raw === undefined || !SETTING_KEYS.includes(key as keyof SelenaDemoSettings)) return null
    const value = raw === 'true' ? true : raw === 'false' ? false : Number(raw)
    const parsed = selenaDemoSettingsSchema.shape[key as keyof SelenaDemoSettings].safeParse(value)
    if (!parsed.success) return null
    patch[key] = parsed.data
  }
  return patch as Partial<SelenaDemoSettings>
}

export function parseLotAlertDecisions(argv: readonly string[]): Record<LotAlertDecisionKey, SelenaApprovalVerdict> {
  const decisions: Record<LotAlertDecisionKey, SelenaApprovalVerdict> = { lotBlock: 'approve', qualitySummary: 'approve', labTask: 'approve' }
  for (const key of LOT_ALERT_DECISION_KEYS) {
    if (argv.includes('--reject') || argv.includes(`--reject-${key}`)) decisions[key] = 'reject'
  }
  return decisions
}
