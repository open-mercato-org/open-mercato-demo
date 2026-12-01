import type { EntityManager } from '@mikro-orm/postgresql'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { companyAddedPayloadSchema } from '../data/validators'
import { resolveBizdevAutoStart } from '../lib/autoStart'
import { findPipelineRun, isActiveStatus } from '../lib/projection'
import { startBizdevProcess } from '../lib/processStarter'
import { resolvePeers } from '../lib/peers'
import { parseScopedPayload, resolveHumanInitiator, resolveSubscriberContainer, type SubscriberContext } from '../lib/subscriberSupport'

const logger = createLogger('bizdev_agents').child({ subscriber: 'company-added' })

export const metadata = {
  event: 'prospects.company.added',
  persistent: true,
  id: 'bizdev_agents:company-added',
}

export default async function handle(payload: unknown, ctx: SubscriberContext): Promise<void> {
  if (!resolveBizdevAutoStart()) return
  const event = parseScopedPayload(companyAddedPayloadSchema, payload, ctx)
  if (!event) {
    logger.warn('Ignoring prospects.company.added with an unusable payload')
    return
  }
  const scope = { tenantId: event.tenantId, organizationId: event.organizationId }
  const container = resolveSubscriberContainer(ctx)
  const em = container.resolve<EntityManager>('em').fork()
  const current = await findPipelineRun(em, scope, { kind: 'company', id: event.companyId })
  if (current && current.lastProcess === 'research' && isActiveStatus(current.status)) return
  const peers = resolvePeers(container)
  const onBehalfOfUserId = await resolveHumanInitiator(em, scope, peers, { actorUserId: event.actorUserId, strategyId: event.strategyId })
  await startBizdevProcess(container, em, {
    scope,
    process: 'research',
    subject: { kind: 'company', id: event.companyId },
    input: { companyId: event.companyId, strategyId: event.strategyId },
    onBehalfOfUserId,
    idempotencyKey: `research:added:${event.profileId ?? `${event.companyId}:${event.strategyId}`}`,
    initialStep: 'researching',
    links: { customerCompanyId: event.companyId, strategyId: event.strategyId },
  })
}
