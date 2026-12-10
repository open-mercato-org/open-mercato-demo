import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { EntityManager } from '@mikro-orm/postgresql'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { getAuthFromRequest } from '@open-mercato/shared/lib/auth/server'
import { createRequestContainer } from '@open-mercato/shared/lib/di/container'
import { pricingCatalogQuerySchema } from '../../../data/validators'
import { availableKeySet, listEffectiveCatalog, listProviderModels } from '../../../lib/pricing/catalogService'
import { BUILTIN_PRICE_SNAPSHOT } from '../../../lib/pricing/builtinSnapshot'
import { agentOrchestratorTag } from '../../openapi'

/**
 * The tenant's effective model price catalog: one row per provider/model with
 * the version in force (tenant override > env > LiteLLM > models.dev > built-in),
 * whether a connected provider serves it, and how the tenant's agents used it
 * over the last 30 days. Also returns the provider model listings it joined.
 */

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['agent_orchestrator.agents.view'] },
}

export async function GET(req: Request) {
  const auth = await getAuthFromRequest(req)
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const url = new URL(req.url)
  const parsed = pricingCatalogQuerySchema.safeParse(Object.fromEntries(url.searchParams))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid query', details: parsed.error.issues }, { status: 400 })
  const container = await createRequestContainer()
  const em = (container.resolve('em') as EntityManager).fork()
  const providers = await listProviderModels({ refresh: parsed.data.refresh })
  const items = await listEffectiveCatalog(em, auth.tenantId ?? null, parsed.data, availableKeySet(providers))
  return NextResponse.json({
    items,
    total: items.length,
    providers: providers.map((entry) => ({ provider: entry.provider, modelCount: entry.models.length, error: entry.error, fetchedAt: entry.fetchedAt })),
    unpricedModels: providers.flatMap((entry) =>
      entry.models
        .filter((model) => !items.some((item) => item.model === model))
        .map((model) => ({ provider: entry.provider, model })),
    ),
    builtinSnapshotDate: BUILTIN_PRICE_SNAPSHOT.snapshotDate,
  })
}

const rate = z.string().nullable()
const catalogItemSchema = z.object({
  key: z.string(),
  provider: z.string(),
  model: z.string(),
  source: z.string(),
  pricingVersionId: z.string(),
  effectiveFrom: z.string(),
  currency: z.string(),
  inputPer1M: rate,
  cachedInputPer1M: rate,
  cacheWritePer1M: rate,
  outputPer1M: rate,
  contextWindow: z.number().nullable(),
  hasContextTiers: z.boolean(),
  hasServiceTiers: z.boolean(),
  available: z.boolean(),
  usage: z.object({ runs: z.number(), agents: z.number(), costMicros: z.number() }).nullable(),
})

export const openApi: OpenApiRouteDoc = {
  tag: agentOrchestratorTag,
  summary: 'Model price catalog',
  methods: {
    GET: {
      summary: 'List the effective model prices for the tenant',
      description:
        'One row per provider/model with the price version in force (tenant override, deployment env, LiteLLM, models.dev, or the built-in snapshot), standard-tier rates per 1M tokens, whether a connected provider serves the model, and 30-day usage by the tenant’s agents. Provider model lists come from each configured provider’s /models endpoint (keys never leave the server). Gated by agent_orchestrator.agents.view.',
      query: pricingCatalogQuerySchema,
      responses: [
        {
          status: 200,
          description: 'Catalog',
          schema: z.object({
            items: z.array(catalogItemSchema),
            total: z.number(),
            providers: z.array(z.object({ provider: z.string(), modelCount: z.number(), error: z.string().nullable(), fetchedAt: z.string() })),
            unpricedModels: z.array(z.object({ provider: z.string(), model: z.string() })),
            builtinSnapshotDate: z.string(),
          }),
        },
      ],
      errors: [{ status: 401, description: 'Unauthorized', schema: z.object({ error: z.string() }) }],
    },
  },
}
