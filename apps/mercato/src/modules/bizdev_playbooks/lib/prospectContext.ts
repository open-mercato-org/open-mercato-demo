import { z } from 'zod'
import type { AwilixContainer } from 'awilix'
import { matchContextBaseSchema, type MatchContextBase } from '../data/validators'
import type { PlaybookScope } from './repository'

export const PROSPECT_SERVICE_KEY = 'prospectService'

export type ProspectMatchContextResult = {
  strategyId: string | null
  context: MatchContextBase
}

type ProspectServiceLike = {
  getMatchContext: (prospectId: string, scope: PlaybookScope) => Promise<unknown>
}

const wrappedResultSchema = z.object({
  strategyId: z.string().uuid().nullable().optional(),
  context: matchContextBaseSchema,
})

const flatResultSchema = matchContextBaseSchema.extend({
  strategyId: z.string().uuid().nullable().optional(),
})

export type ProspectContextOutcome =
  | { status: 'ok'; result: ProspectMatchContextResult }
  | { status: 'unavailable' }
  | { status: 'not_found' }
  | { status: 'invalid' }

export function tryResolveProspectService(container: Pick<AwilixContainer, 'resolve'>): ProspectServiceLike | null {
  try {
    const service = container.resolve<ProspectServiceLike | undefined>(PROSPECT_SERVICE_KEY)
    return service && typeof service.getMatchContext === 'function' ? service : null
  } catch {
    return null
  }
}

export function parseProspectContext(raw: unknown): ProspectMatchContextResult | null {
  const wrapped = wrappedResultSchema.safeParse(raw)
  if (wrapped.success) return { strategyId: wrapped.data.strategyId ?? null, context: wrapped.data.context }
  const flat = flatResultSchema.safeParse(raw)
  if (flat.success) {
    const { strategyId, ...context } = flat.data
    return { strategyId: strategyId ?? null, context }
  }
  return null
}

export async function resolveProspectMatchContext(
  container: Pick<AwilixContainer, 'resolve'>,
  prospectId: string,
  scope: PlaybookScope,
): Promise<ProspectContextOutcome> {
  const service = tryResolveProspectService(container)
  if (!service) return { status: 'unavailable' }
  const raw = await service.getMatchContext(prospectId, scope)
  if (raw === null || raw === undefined) return { status: 'not_found' }
  const parsed = parseProspectContext(raw)
  return parsed ? { status: 'ok', result: parsed } : { status: 'invalid' }
}
