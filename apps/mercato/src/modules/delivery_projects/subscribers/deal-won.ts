import type { EntityManager } from '@mikro-orm/postgresql'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { dealWonPayloadSchema, type ProjectFromDealInput } from '../data/validators'
import type { ProjectFromDealResult } from '../commands/project-from-deal'
import { findProjectByDeal } from '../lib/projectLookup'
import { loadWonDeal, readCompanyLifecycle, setCompanyLifecycleStage } from '../lib/customersBridge'
import { handleDealWon, type DealWonDeps } from '../lib/dealWon'
import { loadPipelineConfig } from '../lib/pipelineConfig'
import { buildSystemCommandContext, executeCommand, type DeliveryScope, type Resolver } from '../lib/runtime'
import { parseScopedPayload, resolveSubscriberContainer, type SubscriberContext } from '../lib/subscriberPayload'

const logger = createLogger('delivery_projects').child({ subscriber: 'deal-won' })

export const metadata = {
  event: 'customers.deal.won',
  persistent: true,
  id: 'delivery_projects:deal-won',
}

export function buildDealWonDeps(container: Resolver, scope: DeliveryScope): DealWonDeps {
  const em = container.resolve<EntityManager>('em').fork()
  const commandCtx = buildSystemCommandContext(container, scope)
  return {
    loadPipelineConfig: () => loadPipelineConfig(container, scope),
    loadDeal: (dealId) => loadWonDeal(em, scope, dealId),
    readCompanyLifecycle: (companyId) => readCompanyLifecycle(em, scope, companyId),
    setCompanyLifecycle: (companyId, lifecycleStage) => setCompanyLifecycleStage(commandCtx, scope, companyId, lifecycleStage),
    findProjectIdForDeal: async (dealId) => (await findProjectByDeal(em, scope, dealId))?.id ?? null,
    createProjectFromDeal: async (dealId) => {
      const result = await executeCommand<ProjectFromDealInput, ProjectFromDealResult>(
        commandCtx,
        'delivery_projects.project.create_from_deal',
        { dealId, tenantId: scope.tenantId, organizationId: scope.organizationId },
      )
      return result.projectId
    },
  }
}

export default async function handle(payload: unknown, ctx: SubscriberContext): Promise<void> {
  const parsed = parseScopedPayload(dealWonPayloadSchema, payload, ctx)
  if (!parsed.ok) {
    logger.warn('Ignoring customers.deal.won with an unusable payload', { reason: parsed.reason, issues: parsed.issues })
    return
  }
  const scope = { tenantId: parsed.value.tenantId, organizationId: parsed.value.organizationId }
  const container = resolveSubscriberContainer(ctx)
  const result = await handleDealWon(buildDealWonDeps(container, scope), parsed.value.id)
  if (result.outcome === 'created' || result.outcome === 'already_exists') {
    logger.info('Won BizDev deal processed', { dealId: parsed.value.id, outcome: result.outcome, projectId: result.projectId })
  }
}
