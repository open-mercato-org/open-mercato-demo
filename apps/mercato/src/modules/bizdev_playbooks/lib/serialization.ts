import type { BizdevHook, BizdevStrategy, BizdevStrategyVersion } from '../data/entities'
import type {
  BandThresholds,
  ConditionNode,
  HookChannel,
  HookStatus,
  PublishedFigure,
  StrategyStatus,
  StrategyTrigger,
  StrategyVersionStatus,
  StrategyWeights,
  TargetSeat,
} from '../data/validators'

export type SerializedStrategy = {
  id: string
  name: string
  description: string | null
  managerUserId: string | null
  status: StrategyStatus
  currentVersionId: string | null
  tenantId: string
  organizationId: string
  updatedAt: string | null
}

export type SerializedStrategyVersion = {
  id: string
  strategyId: string
  versionNumber: number
  status: StrategyVersionStatus
  segment: string
  industries: string[]
  sizeMin: number | null
  sizeMax: number | null
  geographies: string[]
  targetSeats: TargetSeat[]
  triggers: StrategyTrigger[]
  weights: StrategyWeights
  bandThresholds: BandThresholds
  confidenceThreshold: number
  contentHash: string
  changelog: string | null
  publishedAt: string | null
  publishedByUserId: string | null
  tenantId: string
  organizationId: string
  updatedAt: string | null
}

export type SerializedHook = {
  id: string
  strategyId: string | null
  title: string
  caseSummary: string | null
  publishedCaseUrl: string | null
  publishedFigures: PublishedFigure[]
  messageTemplate: string | null
  channels: HookChannel[]
  useWhen: ConditionNode | null
  dontUseWhen: ConditionNode | null
  priority: number
  status: HookStatus
  wentLiveAt: string | null
  wentLiveByUserId: string | null
  tenantId: string
  organizationId: string
  updatedAt: string | null
}

function iso(value: Date | string | null | undefined): string | null {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

function cloneJson<T>(value: T): T {
  return value === null || value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T)
}

export function toThresholdNumber(value: string | number | null | undefined): number {
  const parsed = typeof value === 'string' ? Number(value) : value
  return typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : 0.7
}

export function toThresholdColumn(value: number): string {
  return (Math.round(value * 100) / 100).toFixed(2)
}

export function serializeStrategy(entity: BizdevStrategy): SerializedStrategy {
  return {
    id: entity.id,
    name: entity.name,
    description: entity.description ?? null,
    managerUserId: entity.managerUserId ?? null,
    status: entity.status,
    currentVersionId: entity.currentVersionId ?? null,
    tenantId: entity.tenantId,
    organizationId: entity.organizationId,
    updatedAt: iso(entity.updatedAt),
  }
}

export function serializeVersion(entity: BizdevStrategyVersion): SerializedStrategyVersion {
  return {
    id: entity.id,
    strategyId: entity.strategyId,
    versionNumber: entity.versionNumber,
    status: entity.status,
    segment: entity.segment ?? '',
    industries: [...(entity.industries ?? [])],
    sizeMin: entity.sizeMin ?? null,
    sizeMax: entity.sizeMax ?? null,
    geographies: [...(entity.geographies ?? [])],
    targetSeats: cloneJson(entity.targetSeats ?? []),
    triggers: cloneJson(entity.triggers ?? []),
    weights: cloneJson(entity.weights),
    bandThresholds: cloneJson(entity.bandThresholds),
    confidenceThreshold: toThresholdNumber(entity.confidenceThreshold),
    contentHash: entity.contentHash,
    changelog: entity.changelog ?? null,
    publishedAt: iso(entity.publishedAt),
    publishedByUserId: entity.publishedByUserId ?? null,
    tenantId: entity.tenantId,
    organizationId: entity.organizationId,
    updatedAt: iso(entity.updatedAt),
  }
}

export function serializeHook(entity: BizdevHook): SerializedHook {
  return {
    id: entity.id,
    strategyId: entity.strategyId ?? null,
    title: entity.title,
    caseSummary: entity.caseSummary ?? null,
    publishedCaseUrl: entity.publishedCaseUrl ?? null,
    publishedFigures: cloneJson(entity.publishedFigures ?? []),
    messageTemplate: entity.messageTemplate ?? null,
    channels: [...(entity.channels ?? [])],
    useWhen: cloneJson(entity.useWhen ?? null),
    dontUseWhen: cloneJson(entity.dontUseWhen ?? null),
    priority: entity.priority,
    status: entity.status,
    wentLiveAt: iso(entity.wentLiveAt),
    wentLiveByUserId: entity.wentLiveByUserId ?? null,
    tenantId: entity.tenantId,
    organizationId: entity.organizationId,
    updatedAt: iso(entity.updatedAt),
  }
}

export function toRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

export function readString(record: Record<string, unknown>, ...keys: string[]): string | null {
  for (const key of keys) {
    const value = record[key]
    if (typeof value === 'string') return value
    if (typeof value === 'number') return String(value)
  }
  return null
}

export function readNumber(record: Record<string, unknown>, ...keys: string[]): number | null {
  for (const key of keys) {
    const value = record[key]
    if (typeof value === 'number' && Number.isFinite(value)) return value
    if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) return Number(value)
  }
  return null
}

export function readJson(record: Record<string, unknown>, ...keys: string[]): unknown {
  for (const key of keys) {
    const value = record[key]
    if (value === undefined) continue
    if (typeof value === 'string') {
      try {
        return JSON.parse(value)
      } catch {
        return null
      }
    }
    return value
  }
  return undefined
}

export function readStringArray(record: Record<string, unknown>, ...keys: string[]): string[] {
  const value = readJson(record, ...keys)
  if (Array.isArray(value)) return value.filter((entry): entry is string => typeof entry === 'string')
  const raw = keys.map((key) => record[key]).find((entry) => typeof entry === 'string')
  if (typeof raw === 'string' && raw.startsWith('{') && raw.endsWith('}')) {
    return raw
      .slice(1, -1)
      .split(',')
      .map((entry) => entry.replace(/^"|"$/g, '').trim())
      .filter((entry) => entry.length > 0)
  }
  return []
}

export function toIso(value: unknown): string | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString()
  if (typeof value === 'string' && value) {
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? null : date.toISOString()
  }
  return null
}
