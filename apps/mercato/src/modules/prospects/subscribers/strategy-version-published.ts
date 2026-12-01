import { createRequestContainer } from '@open-mercato/shared/lib/di/container'
import type { EntityManager } from '@mikro-orm/postgresql'
import { z } from 'zod'
import { listStrategyProspectIds, startStrategyRescore } from '../lib/jobs'

export const metadata = {
  event: 'bizdev_playbooks.strategy_version.published',
  persistent: true,
  id: 'prospects:strategy-version-published-rescore',
}

const payloadSchema = z
  .object({
    strategyId: z.string().uuid(),
    versionId: z.string().uuid().nullable().optional(),
    tenantId: z.string().uuid(),
    organizationId: z.string().uuid(),
    actorUserId: z.string().uuid().nullable().optional(),
    publishedByUserId: z.string().uuid().nullable().optional(),
  })
  .passthrough()

type SubscriberContext = {
  resolve: <T = unknown>(name: string) => T
  tenantId?: string | null
  organizationId?: string | null
}

export default async function handle(payload: unknown, ctx: SubscriberContext): Promise<void> {
  const parsed = payloadSchema.safeParse(payload)
  if (!parsed.success) return
  const data = parsed.data
  if (ctx.tenantId && ctx.tenantId !== data.tenantId) return
  if (ctx.organizationId && ctx.organizationId !== data.organizationId) return
  const scope = {
    tenantId: data.tenantId,
    organizationId: data.organizationId,
    userId: data.publishedByUserId ?? data.actorUserId ?? null,
  }
  const container = await createRequestContainer()
  const em = (container.resolve('em') as EntityManager).fork()
  const ids = await listStrategyProspectIds(em, scope, data.strategyId)
  await startStrategyRescore(container, {
    strategyId: data.strategyId,
    strategyVersionId: data.versionId ?? null,
    scope,
    totalCount: ids.length,
  })
}
