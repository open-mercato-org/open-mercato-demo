import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { EntityManager } from '@mikro-orm/postgresql'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { getAuthFromRequest } from '@open-mercato/shared/lib/auth/server'
import { createRequestContainer } from '@open-mercato/shared/lib/di/container'
import { pricingCatalogQuerySchema } from '../../../data/validators'
import { modelIdCandidates } from '../../../lib/pricing/modelIds'
import { availableKeySet, listEffectiveCatalog, listProviderModels, unpricedProviderModels } from '../../../lib/pricing/catalogService'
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
  const query = parsed.data
  const providers = await listProviderModels({ refresh: query.refresh })
  const catalog = await listEffectiveCatalog(
    em,
    auth.tenantId ?? null,
    query.model ? { models: modelIdCandidates(query.model) } : {},
    availableKeySet(providers),
  )
  const needle = query.q?.trim().toLowerCase() ?? ''
  const matching = needle ? catalog.filter((item) => item.key.toLowerCase().includes(needle)) : catalog
  const providerOptions = [...new Set(matching.map((item) => item.provider))].sort()
  const byProvider = query.provider ? matching.filter((item) => item.provider === query.provider) : matching
  const onlyAvailable = query.onlyAvailable || query.scope === 'available'
  const onlyUsed = query.onlyUsed || query.scope === 'used'
  const scoped = byProvider.filter((item) => (!onlyAvailable || item.available) && (!onlyUsed || item.usage != null))
  const page = query.page ?? 1
  const items = query.pageSize ? scoped.slice((page - 1) * query.pageSize, page * query.pageSize) : scoped
  return NextResponse.json({
    items,
    total: scoped.length,
    page,
    pageSize: query.pageSize ?? scoped.length,
    counts: {
      all: byProvider.length,
      available: byProvider.filter((item) => item.available).length,
      used: byProvider.filter((item) => item.usage != null).length,
    },
    providerOptions,
    providers: providers.map((entry) => ({ provider: entry.provider, modelCount: entry.models.length, error: entry.error, fetchedAt: entry.fetchedAt })),
    unpricedModels: query.model ? [] : unpricedProviderModels(providers, catalog),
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
        'Paged with `page`/`pageSize` (all rows when `pageSize` is omitted); `scope`, `provider` and `q` filter, while `counts` and `providerOptions` describe the search before scope and provider filters. `model` narrows to one model id (and its dated aliases) without loading the whole catalog. One row per provider/model with the price version in force (tenant override, deployment env, LiteLLM, models.dev, or the built-in snapshot), standard-tier rates per 1M tokens, whether a connected provider serves the model, and 30-day usage by the tenant’s agents. Provider model lists come from each configured provider’s /models endpoint (keys never leave the server). Gated by agent_orchestrator.agents.view.',
      query: pricingCatalogQuerySchema,
      responses: [
        {
          status: 200,
          description: 'Catalog',
          schema: z.object({
            items: z.array(catalogItemSchema),
            total: z.number(),
            page: z.number(),
            pageSize: z.number(),
            counts: z.object({ all: z.number(), available: z.number(), used: z.number() }),
            providerOptions: z.array(z.string()),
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
