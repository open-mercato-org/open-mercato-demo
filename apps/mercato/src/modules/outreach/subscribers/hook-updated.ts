import type { EntityManager } from '@mikro-orm/postgresql'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { hookUpdatedPayloadSchema } from '../data/validators'
import { findActiveDrafts } from '../lib/queries'
import { buildSystemCommandContext, executeCommand } from '../lib/runtime'
import { parseScopedPayload, resolveSubscriberContainer, type SubscriberContext } from '../lib/subscriberPayload'

const logger = createLogger('outreach').child({ subscriber: 'hook-updated' })

export const metadata = {
  event: 'bizdev_playbooks.hook.updated',
  persistent: true,
  id: 'outreach:hook-updated',
}

export default async function handle(payload: unknown, ctx: SubscriberContext): Promise<void> {
  const parsed = parseScopedPayload(hookUpdatedPayloadSchema, payload, ctx)
  if (!parsed.ok) {
    logger.warn('Ignoring bizdev_playbooks.hook.updated with an unusable payload', { reason: parsed.reason })
    return
  }
  const event = parsed.value
  const scope = { tenantId: event.tenantId, organizationId: event.organizationId }
  const isLive = event.status === 'live'
  const channels = event.channels ?? null
  if (isLive && !channels) return
  const container = resolveSubscriberContainer(ctx)
  const em = (container.resolve('em') as EntityManager).fork()
  const drafts = await findActiveDrafts(em, scope, { hookId: event.id })
  const affected = drafts.filter((draft) => !isLive || (channels !== null && !channels.includes(draft.channel)))
  if (affected.length === 0) return
  const commandCtx = buildSystemCommandContext(container, scope)
  for (const draft of affected) {
    await executeCommand(commandCtx, 'outreach.draft.supersede', {
      id: draft.id,
      reason: 'hook_not_live',
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
    })
  }
  logger.info('Superseded drafts on a hook that left Live', { hookId: event.id, count: affected.length })
}
