import { createRequestContainer } from '@open-mercato/shared/lib/di/container'
import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import { z } from 'zod'
import type { CommandBus } from '@open-mercato/shared/lib/commands'
import { findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { Prospect } from '../data/entities'
import { RESCORE_BATCH_SIZE } from '../data/constants'
import { buildSystemCommandContext } from '../commands/shared'

export const metadata = {
  event: 'customers.person.updated',
  persistent: true,
  id: 'prospects:person-updated-owner-sync',
}

const payloadSchema = z
  .object({
    id: z.string().uuid().optional(),
    entityId: z.string().uuid().optional(),
    tenantId: z.string().uuid(),
    organizationId: z.string().uuid(),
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
  const personId = parsed.data.entityId ?? parsed.data.id
  if (!personId) return
  if (ctx.tenantId && ctx.tenantId !== parsed.data.tenantId) return
  if (ctx.organizationId && ctx.organizationId !== parsed.data.organizationId) return
  const scope = { tenantId: parsed.data.tenantId, organizationId: parsed.data.organizationId }
  const container = await createRequestContainer()
  const em = (container.resolve('em') as EntityManager).fork()
  const prospects = await findWithDecryption(
    em,
    Prospect,
    { ...scope, customerPersonId: personId, deletedAt: null } as FilterQuery<Prospect>,
    {},
    scope,
  )
  if (prospects.length === 0) return
  const commandBus = container.resolve('commandBus') as CommandBus
  const ids = prospects.map((prospect) => prospect.id)
  for (let offset = 0; offset < ids.length; offset += RESCORE_BATCH_SIZE) {
    await commandBus.execute('prospects.prospect.rescore', {
      input: { ...scope, prospectIds: ids.slice(offset, offset + RESCORE_BATCH_SIZE) },
      ctx: buildSystemCommandContext(container, scope),
    })
  }
}
