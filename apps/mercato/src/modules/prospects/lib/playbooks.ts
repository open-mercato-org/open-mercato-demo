import { z } from 'zod'
import { DEFAULT_CONFIDENCE_THRESHOLD } from '../data/constants'
import type { ScoringVersion } from './scorer'

export const BIZDEV_PLAYBOOK_SERVICE_KEY = 'bizdevPlaybookService'

export type PlaybookScope = { tenantId: string; organizationId: string }

export type StrategyVersionSnapshot = ScoringVersion & {
  id: string
  strategyId: string
  versionNumber: number | null
  confidenceThreshold: number
  publishedByUserId: string | null
}

type PlaybookServiceLike = {
  getCurrentVersion: (scope: PlaybookScope, strategyId: string) => Promise<unknown>
  getVersion: (scope: PlaybookScope, versionId: string) => Promise<unknown>
  getStrategy?: (scope: PlaybookScope, strategyId: string) => Promise<unknown>
}

type Resolver = { resolve: <T = unknown>(name: string) => T }

const numberOrNull = z.preprocess(
  (value) => (value === null || value === undefined || value === '' ? null : Number(value)),
  z.number().finite().nullable(),
)

const versionSchema = z.object({
  id: z.string().uuid(),
  strategyId: z.string().uuid(),
  versionNumber: numberOrNull.optional(),
  industries: z.array(z.string()).default([]),
  sizeMin: numberOrNull.optional(),
  sizeMax: numberOrNull.optional(),
  geographies: z.array(z.string()).default([]),
  targetSeats: z
    .array(z.object({ title: z.string(), priority: z.coerce.number().int().min(1).max(5).catch(5) }).passthrough())
    .default([]),
  triggers: z
    .array(z.object({ key: z.string(), label: z.string().nullable().optional(), maxAgeDays: z.coerce.number().int().min(1) }).passthrough())
    .default([]),
  weights: z.object({ fit: z.coerce.number(), warmth: z.coerce.number(), timing: z.coerce.number() }),
  bandThresholds: z.object({ hot: z.coerce.number(), warm: z.coerce.number() }),
  confidenceThreshold: numberOrNull.optional(),
  publishedByUserId: z.string().uuid().nullable().optional(),
}).passthrough()

const strategySchema = z.object({ managerUserId: z.string().uuid().nullable().optional() }).passthrough()

export function parseStrategyVersion(raw: unknown): StrategyVersionSnapshot | null {
  const parsed = versionSchema.safeParse(raw)
  if (!parsed.success) return null
  const data = parsed.data
  return {
    id: data.id,
    strategyId: data.strategyId,
    versionNumber: data.versionNumber ?? null,
    industries: data.industries,
    sizeMin: data.sizeMin ?? null,
    sizeMax: data.sizeMax ?? null,
    geographies: data.geographies,
    targetSeats: data.targetSeats.map((seat) => ({ title: seat.title, priority: seat.priority })),
    triggers: data.triggers.map((trigger) => ({ key: trigger.key, label: trigger.label ?? null, maxAgeDays: trigger.maxAgeDays })),
    weights: { fit: data.weights.fit, warmth: data.weights.warmth, timing: data.weights.timing },
    bandThresholds: { hot: data.bandThresholds.hot, warm: data.bandThresholds.warm },
    confidenceThreshold: data.confidenceThreshold ?? DEFAULT_CONFIDENCE_THRESHOLD,
    publishedByUserId: data.publishedByUserId ?? null,
  }
}

export function tryResolvePlaybookService(container: Resolver): PlaybookServiceLike | null {
  try {
    const service = container.resolve<PlaybookServiceLike | undefined>(BIZDEV_PLAYBOOK_SERVICE_KEY)
    if (!service || typeof service.getCurrentVersion !== 'function' || typeof service.getVersion !== 'function') return null
    return service
  } catch {
    return null
  }
}

export type PlaybookGateway = {
  available: boolean
  getCurrentVersion: (strategyId: string) => Promise<StrategyVersionSnapshot | null>
  getVersion: (versionId: string) => Promise<StrategyVersionSnapshot | null>
  getManagerUserId: (strategyId: string) => Promise<string | null>
}

export function createPlaybookGateway(container: Resolver, scope: PlaybookScope): PlaybookGateway {
  const service = tryResolvePlaybookService(container)
  const currentCache = new Map<string, Promise<StrategyVersionSnapshot | null>>()
  const versionCache = new Map<string, Promise<StrategyVersionSnapshot | null>>()
  return {
    available: service !== null,
    getCurrentVersion(strategyId) {
      if (!service) return Promise.resolve(null)
      const cached = currentCache.get(strategyId)
      if (cached) return cached
      const pending = service.getCurrentVersion(scope, strategyId).then(parseStrategyVersion)
      currentCache.set(strategyId, pending)
      return pending
    },
    getVersion(versionId) {
      if (!service) return Promise.resolve(null)
      const cached = versionCache.get(versionId)
      if (cached) return cached
      const pending = service.getVersion(scope, versionId).then(parseStrategyVersion)
      versionCache.set(versionId, pending)
      return pending
    },
    async getManagerUserId(strategyId) {
      if (!service) return null
      if (typeof service.getStrategy === 'function') {
        const parsed = strategySchema.safeParse(await service.getStrategy(scope, strategyId))
        if (parsed.success && parsed.data.managerUserId) return parsed.data.managerUserId
      }
      const current = await this.getCurrentVersion(strategyId)
      return current?.publishedByUserId ?? null
    },
  }
}
