import type { TranslateFn } from '@open-mercato/shared/lib/i18n/context'

type Translate = TranslateFn

const TRIGGER_FALLBACKS: Record<string, string> = {
  new_coo: 'New COO hired',
  new_cto: 'New CTO hired',
  new_ceo: 'New CEO hired',
  new_cfo: 'New CFO hired',
  fleet_expansion: 'Fleet expansion',
  funding_round: 'Funding round',
}

const FACT_KEY_FALLBACKS: Record<string, string> = {
  industry: 'Industry',
  headcount: 'Headcount',
  hq_country: 'HQ country',
  revenue: 'Revenue',
  website: 'Website',
}

const TECH_ACRONYMS = new Set(['erp', 'crm', 'tms', 'wms', 'hr', 'bi', 'it', 'api'])

export function titleCaseKey(key: string): string {
  const words = key
    .replace(/^trigger:/, '')
    .split(/[._:\-\s]+/)
    .filter((word) => word.length > 0)
  if (words.length === 0) return key
  return words
    .map((word, index) => {
      if (TECH_ACRONYMS.has(word.toLowerCase())) return word.toUpperCase()
      if (word.toLowerCase() === 'hq') return 'HQ'
      return index === 0 ? word.charAt(0).toUpperCase() + word.slice(1) : word
    })
    .join(' ')
}

export function normalizeTriggerKey(key: string): string {
  return key.trim().toLowerCase().replace(/^trigger:/, '')
}

export function isTriggerKey(key: string): boolean {
  return key.startsWith('trigger:') || normalizeTriggerKey(key) in TRIGGER_FALLBACKS
}

export function triggerLabel(t: Translate, key: string): string {
  const bare = normalizeTriggerKey(key)
  return t(`prospects.triggers.${bare}`, TRIGGER_FALLBACKS[bare] ?? titleCaseKey(bare))
}

export function factKeyLabel(t: Translate, key: string): string {
  if (isTriggerKey(key)) {
    return t('prospects.facts.keys.signal', 'Signal: {label}', { label: triggerLabel(t, key) })
  }
  if (key.startsWith('tech.')) {
    const tech = key.slice('tech.'.length)
    return t('prospects.facts.keys.tech', 'Tech: {label}', { label: t(`prospects.facts.keys.tech_${tech}`, titleCaseKey(tech)) })
  }
  return t(`prospects.facts.keys.${key}`, FACT_KEY_FALLBACKS[key] ?? titleCaseKey(key))
}

export function daysAgoLabel(t: Translate, days: number): string {
  if (days <= 0) return t('prospects.time.today', 'today')
  if (days === 1) return t('prospects.time.dayAgo', '1 day ago')
  return t('prospects.time.daysAgo', '{count} days ago', { count: days })
}

export function sourceHost(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return null
  }
}
