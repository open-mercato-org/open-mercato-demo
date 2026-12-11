import { LOT_ALERT_DECISION_KEYS, nordisDemoSettingsSchema, type LotAlertDecisionKey, type NordisDemoSettings } from '../data/validators'
import type { NordisApprovalVerdict } from './approve'

export const SETTING_KEYS = Object.keys(nordisDemoSettingsSchema.shape) as Array<keyof NordisDemoSettings>

export function parseSettingAssignments(argv: readonly string[]): Partial<NordisDemoSettings> | null {
  const patch: Record<string, unknown> = {}
  for (const entry of argv) {
    const [key, raw] = entry.split('=')
    if (!key || raw === undefined || !SETTING_KEYS.includes(key as keyof NordisDemoSettings)) return null
    const value = raw === 'true' ? true : raw === 'false' ? false : Number(raw)
    const parsed = nordisDemoSettingsSchema.shape[key as keyof NordisDemoSettings].safeParse(value)
    if (!parsed.success) return null
    patch[key] = parsed.data
  }
  return patch as Partial<NordisDemoSettings>
}

export function parseLotAlertDecisions(argv: readonly string[]): Record<LotAlertDecisionKey, NordisApprovalVerdict> {
  const decisions: Record<LotAlertDecisionKey, NordisApprovalVerdict> = { lotBlock: 'approve', qualitySummary: 'approve', labTask: 'approve' }
  for (const key of LOT_ALERT_DECISION_KEYS) {
    if (argv.includes('--reject') || argv.includes(`--reject-${key}`)) decisions[key] = 'reject'
  }
  return decisions
}
