import type { EntityManager } from '@mikro-orm/postgresql'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { factConfirmedPayloadSchema } from '../data/validators'
import { resolveBizdevAutoStart } from '../lib/autoStart'
import { startBizdevProcess } from '../lib/processStarter'
import { findChampionProspectIds, resolvePeers } from '../lib/peers'
import { evaluateDraftCandidate, parseScopedPayload, resolveSubscriberContainer, type SubscriberContext } from '../lib/subscriberSupport'

const logger = createLogger('bizdev_agents').child({ subscriber: 'fact-confirmed' })

export const metadata = {
  event: 'prospects.fact.confirmed',
  persistent: true,
  id: 'bizdev_agents:fact-confirmed',
}

export default async function handle(payload: unknown, ctx: SubscriberContext): Promise<void> {
  if (!resolveBizdevAutoStart()) return
  const event = parseScopedPayload(factConfirmedPayloadSchema, payload, ctx)
  if (!event) {
    logger.warn('Ignoring prospects.fact.confirmed with an unusable payload')
    return
  }
  const scope = { tenantId: event.tenantId, organizationId: event.organizationId }
  const container = resolveSubscriberContainer(ctx)
  const em = container.resolve<EntityManager>('em').fork()
  const peers = resolvePeers(container)
  const prospectIds = await findChampionProspectIds(em, scope, { customerCompanyId: event.companyId, strategyId: event.strategyId ?? null })
  for (const prospectId of prospectIds) {
    const candidate = await evaluateDraftCandidate(em, scope, peers, prospectId, 'fact_confirmed', event.factId ?? 'fact')
    if (!candidate || !candidate.decision.start) continue
    await startBizdevProcess(container, em, {
      scope,
      process: 'draft',
      subject: { kind: 'prospect', id: prospectId },
      input: { prospectId },
      onBehalfOfUserId: event.actorUserId ?? candidate.onBehalfOfUserId,
      idempotencyKey: candidate.idempotencyKey,
      initialStep: 'matching',
      links: { prospectId, customerCompanyId: event.companyId, strategyId: event.strategyId ?? null },
    })
  }
}
