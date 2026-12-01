import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import { z } from 'zod'
import type { CommandBus } from '@open-mercato/shared/lib/commands'
import { findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { ProspectCompanyProfile } from '../data/entities'
import { buildSystemCommandContext } from '../commands/shared'

const logger = createLogger('prospects').child({ subscriber: 'crm-deleted' })

const payloadSchema = z
  .object({
    id: z.string().uuid().optional(),
    entityId: z.string().uuid().optional(),
    tenantId: z.string().uuid(),
    organizationId: z.string().uuid(),
  })
  .passthrough()

export type CrmDeletedContext = {
  resolve: <T = unknown>(name: string) => T
  container?: { resolve: <T = unknown>(name: string) => T }
  tenantId?: string | null
  organizationId?: string | null
}

export function parseCrmDeleted(payload: unknown, ctx: CrmDeletedContext) {
  const parsed = payloadSchema.safeParse(payload)
  if (!parsed.success) return null
  const id = parsed.data.entityId ?? parsed.data.id
  if (!id) return null
  if (ctx.tenantId && ctx.tenantId !== parsed.data.tenantId) return null
  if (ctx.organizationId && ctx.organizationId !== parsed.data.organizationId) return null
  return { id, scope: { tenantId: parsed.data.tenantId, organizationId: parsed.data.organizationId } }
}

function containerOf(ctx: CrmDeletedContext) {
  return ctx.container ?? { resolve: ctx.resolve }
}

export async function detachDeletedPerson(payload: unknown, ctx: CrmDeletedContext): Promise<void> {
  const event = parseCrmDeleted(payload, ctx)
  if (!event) return
  const container = containerOf(ctx)
  const commandBus = container.resolve<CommandBus>('commandBus')
  await commandBus.execute('prospects.person.detach', {
    input: { ...event.scope, customerPersonId: event.id },
    ctx: buildSystemCommandContext(container as never, event.scope),
  })
}

export async function removeDeletedCompany(payload: unknown, ctx: CrmDeletedContext): Promise<void> {
  const event = parseCrmDeleted(payload, ctx)
  if (!event) return
  const container = containerOf(ctx)
  const em = container.resolve<EntityManager>('em').fork()
  const profiles = await findWithDecryption(
    em,
    ProspectCompanyProfile,
    { ...event.scope, customerCompanyId: event.id, deletedAt: null } as FilterQuery<ProspectCompanyProfile>,
    {},
    event.scope,
  )
  const commandBus = container.resolve<CommandBus>('commandBus')
  for (const profile of profiles) {
    await commandBus.execute('prospects.company.remove', {
      input: { id: profile.id, ...event.scope },
      ctx: buildSystemCommandContext(container as never, event.scope),
    })
  }
  if (profiles.length > 0) logger.info('Removed prospect profiles of a deleted CRM company', { companyId: event.id, count: profiles.length })
}
