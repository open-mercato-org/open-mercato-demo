import type { StrategyVersionListItem } from '../api/strategy-versions/route'
import type { VersionContentField, VersionContentSource } from '../lib/versionContent'

type Translate = (key: string, fallback?: string, params?: Record<string, string | number>) => string

export function toContentSource(version: StrategyVersionListItem): VersionContentSource {
  return {
    segment: version.segment,
    industries: version.industries,
    sizeMin: version.sizeMin,
    sizeMax: version.sizeMax,
    geographies: version.geographies,
    targetSeats: version.targetSeats,
    triggers: version.triggers,
    weights: version.weights,
    bandThresholds: version.bandThresholds,
    confidenceThreshold: version.confidenceThreshold,
  }
}

export function formatContentField(field: VersionContentField, source: VersionContentSource | null, t: Translate): string {
  if (!source) return '—'
  switch (field) {
    case 'segment':
      return source.segment?.trim() ? source.segment : '—'
    case 'industries':
      return source.industries?.length ? source.industries.join(', ') : '—'
    case 'geographies':
      return source.geographies?.length ? source.geographies.join(', ') : '—'
    case 'sizeMin':
    case 'sizeMax': {
      const value = source[field]
      return typeof value === 'number' ? value.toLocaleString() : '—'
    }
    case 'targetSeats':
      return source.targetSeats?.length
        ? source.targetSeats.map((seat) => `${seat.priority}. ${seat.title}${seat.department ? ` (${seat.department})` : ''}`).join('; ')
        : '—'
    case 'triggers':
      return source.triggers?.length
        ? source.triggers
            .map((trigger) => t('bizdev_playbooks.version.triggers.summary', '{label} ≤ {days} days', { label: trigger.label, days: trigger.maxAgeDays }))
            .join('; ')
        : '—'
    case 'weights':
      return source.weights
        ? t('bizdev_playbooks.version.weights.summary', 'Fit {fit} / Warmth {warmth} / Timing {timing}', {
            fit: source.weights.fit,
            warmth: source.weights.warmth,
            timing: source.weights.timing,
          })
        : '—'
    case 'bandThresholds':
      return source.bandThresholds
        ? t('bizdev_playbooks.version.thresholds.summary', 'Hot ≥ {hot}, Warm ≥ {warm}', {
            hot: source.bandThresholds.hot,
            warm: source.bandThresholds.warm,
          })
        : '—'
    case 'confidenceThreshold': {
      const value = typeof source.confidenceThreshold === 'string' ? Number(source.confidenceThreshold) : source.confidenceThreshold
      return typeof value === 'number' && Number.isFinite(value) ? value.toFixed(2) : '—'
    }
    default:
      return '—'
  }
}
