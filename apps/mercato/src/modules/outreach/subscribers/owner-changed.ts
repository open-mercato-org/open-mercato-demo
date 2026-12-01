import type { EntityManager } from '@mikro-orm/postgresql'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { ownerChangedPayloadSchema } from '../data/validators'
import { findActiveDrafts } from '../lib/queries'
import { buildSystemCommandContext, executeCommand } from '../lib/runtime'
import { parseScopedPayload, resolveSubscriberContainer, type SubscriberContext } from '../lib/subscriberPayload'

const logger = createLogger('outreach').child({ subscriber: 'owner-changed' })

export const metadata = {
  event: 'prospects.prospect.owner_changed',
  persistent: true,
  id: 'outreach:owner-changed',
}

export default async function handle(payload: unknown, ctx: SubscriberContext): Promise<void> {
  const parsed = parseScopedPayload(ownerChangedPayloadSchema, payload, ctx)
  if (!parsed.ok) {
    logger.warn('Ignoring prospects.prospect.owner_changed with an unusable payload', { reason: parsed.reason })
    return
  }
  const event = parsed.value
  if (event.previousOwnerUserId && event.previousOwnerUserId === event.ownerUserId) return
  const scope = { tenantId: event.tenantId, organizationId: event.organizationId }
  const container = resolveSubscriberContainer(ctx)
  const em = (container.resolve('em') as EntityManager).fork()
  const drafts = await findActiveDrafts(em, scope, { prospectId: event.prospectId })
  const approved = drafts.filter((draft) => draft.status === 'approved')
  const commandCtx = buildSystemCommandContext(container, scope)
  for (const draft of approved) {
    await executeCommand(commandCtx, 'outreach.draft.supersede', {
      id: draft.id,
      reason: 'owner_changed',
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
    })
  }
  logger.info('Re-routed outreach drafts to the new owner', {
    prospectId: event.prospectId,
    ownerUserId: event.ownerUserId ?? null,
    pendingRerouted: drafts.length - approved.length,
    approvedSuperseded: approved.length,
  })
}
