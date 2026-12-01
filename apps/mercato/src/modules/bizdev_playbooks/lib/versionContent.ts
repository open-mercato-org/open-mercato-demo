import type {
  BandThresholds,
  StrategyTrigger,
  StrategyVersionContent,
  StrategyWeights,
  TargetSeat,
} from '../data/validators'

export const VERSION_CONTENT_FIELDS = [
  'segment',
  'industries',
  'sizeMin',
  'sizeMax',
  'geographies',
  'targetSeats',
  'triggers',
  'weights',
  'bandThresholds',
  'confidenceThreshold',
] as const

export type VersionContentField = (typeof VERSION_CONTENT_FIELDS)[number]

export type VersionContentSource = {
  segment?: string | null
  industries?: readonly string[] | null
  sizeMin?: number | null
  sizeMax?: number | null
  geographies?: readonly string[] | null
  targetSeats?: readonly TargetSeat[] | null
  triggers?: readonly StrategyTrigger[] | null
  weights?: StrategyWeights | null
  bandThresholds?: BandThresholds | null
  confidenceThreshold?: number | string | null
}

function uniqueSorted(values: readonly string[] | null | undefined, normalize: (value: string) => string): string[] {
  const normalized = (values ?? []).map((value) => normalize(value.trim())).filter((value) => value.length > 0)
  return Array.from(new Set(normalized)).sort()
}

function toThreshold(value: number | string | null | undefined): number {
  const parsed = typeof value === 'string' ? Number(value) : value
  if (typeof parsed !== 'number' || !Number.isFinite(parsed)) return 0.7
  return Math.round(parsed * 100) / 100
}

export function normalizeVersionContent(source: VersionContentSource): StrategyVersionContent {
  return {
    segment: (source.segment ?? '').trim(),
    industries: uniqueSorted(source.industries, (value) => value.toLowerCase()),
    sizeMin: typeof source.sizeMin === 'number' ? source.sizeMin : null,
    sizeMax: typeof source.sizeMax === 'number' ? source.sizeMax : null,
    geographies: uniqueSorted(source.geographies, (value) => value.toUpperCase()),
    targetSeats: (source.targetSeats ?? []).map((seat) => ({
      title: seat.title.trim(),
      seniority: seat.seniority ? seat.seniority.trim() : null,
      department: seat.department ? seat.department.trim() : null,
      priority: seat.priority,
    })),
    triggers: (source.triggers ?? []).map((trigger) => ({
      key: trigger.key.trim(),
      label: trigger.label.trim(),
      maxAgeDays: trigger.maxAgeDays,
    })),
    weights: {
      fit: source.weights?.fit ?? 0,
      warmth: source.weights?.warmth ?? 0,
      timing: source.weights?.timing ?? 0,
    },
    bandThresholds: {
      hot: source.bandThresholds?.hot ?? 0,
      warm: source.bandThresholds?.warm ?? 0,
    },
    confidenceThreshold: toThreshold(source.confidenceThreshold),
  }
}

type CanonicalValue = string | number | boolean | null | CanonicalValue[] | { [key: string]: CanonicalValue }

function canonicalize(value: unknown): CanonicalValue {
  if (value === null || value === undefined) return null
  if (Array.isArray(value)) return value.map((entry) => canonicalize(entry))
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>
    const result: { [key: string]: CanonicalValue } = {}
    for (const key of Object.keys(record).sort()) {
      if (record[key] === undefined) continue
      result[key] = canonicalize(record[key])
    }
    return result
  }
  if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean') return value
  return String(value)
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalize(value))
}

export function canonicalVersionContentJson(source: VersionContentSource): string {
  return canonicalJson(normalizeVersionContent(source))
}

export function diffVersionContent(
  previous: VersionContentSource | null | undefined,
  next: VersionContentSource,
): VersionContentField[] {
  const after = normalizeVersionContent(next)
  if (!previous) return [...VERSION_CONTENT_FIELDS]
  const before = normalizeVersionContent(previous)
  return VERSION_CONTENT_FIELDS.filter((field) => canonicalJson(before[field]) !== canonicalJson(after[field]))
}
