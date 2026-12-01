import type { EntityManager } from '@mikro-orm/postgresql'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { prospectScoredPayloadSchema } from '../data/validators'
import { resolveBizdevAutoStart } from '../lib/autoStart'
import { findPipelineRun } from '../lib/projection'
import { startBizdevProcess } from '../lib/processStarter'
import { resolvePeers } from '../lib/peers'
import { evaluateDraftCandidate, parseScopedPayload, resolveSubscriberContainer, type SubscriberContext } from '../lib/subscriberSupport'

const logger = createLogger('bizdev_agents').child({ subscriber: 'prospect-scored' })

export const metadata = {
  event: 'prospects.prospect.scored',
  persistent: true,
  id: 'bizdev_agents:prospect-scored',
}

export default async function handle(payload: unknown, ctx: SubscriberContext): Promise<void> {
  if (!resolveBizdevAutoStart()) return
  const event = parseScopedPayload(prospectScoredPayloadSchema, payload, ctx)
  if (!event) {
    logger.warn('Ignoring prospects.prospect.scored with an unusable payload')
    return
  }
  const scope = { tenantId: event.tenantId, organizationId: event.organizationId }
  const container = resolveSubscriberContainer(ctx)
  const em = container.resolve<EntityManager>('em').fork()
  const previous = await findPipelineRun(em, scope, { kind: 'prospect', id: event.prospectId })
  const candidate = await evaluateDraftCandidate(
    em,
    scope,
    resolvePeers(container),
    event.prospectId,
    'scored',
    previous?.updatedAt ? String(new Date(previous.updatedAt).getTime()) : 'first',
  )
  if (!candidate || !candidate.decision.start) return
  await startBizdevProcess(container, em, {
    scope,
    process: 'draft',
    subject: { kind: 'prospect', id: event.prospectId },
    input: { prospectId: event.prospectId },
    onBehalfOfUserId: candidate.onBehalfOfUserId,
    idempotencyKey: candidate.idempotencyKey,
    initialStep: 'matching',
    links: {
      prospectId: event.prospectId,
      customerPersonId: event.personId ?? null,
      customerCompanyId: event.companyId ?? null,
      strategyId: event.strategyId ?? null,
    },
  })
}
