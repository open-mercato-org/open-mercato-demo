import type { EntityManager } from '@mikro-orm/postgresql'
import type { AwilixContainer } from 'awilix'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { createRequestContainer } from '@open-mercato/shared/lib/di/container'
import { getTelemetryRuntime } from '@open-mercato/shared/lib/telemetry/runtime'
import * as workflowExecutor from '@open-mercato/core/modules/workflows/lib/workflow-executor'
import type { StartNdaReviewRun } from './startReview'

const logger = createLogger('legal_review').child({ component: 'review-runner' })

/**
 * Starts an NDA review workflow instance and executes it in the background of
 * this process. Shared by the `legal_review.matter.created` subscriber and the
 * `legal_review.matter.start_review` command so both paths run the same way.
 */
export const startNdaReviewRunInProcess: StartNdaReviewRun = async ({
  workflowId,
  correlationKey,
  initialContext,
  initiatedBy,
  scope,
}) => {
  const container = await createRequestContainer()
  const em = container.resolve<EntityManager>('em')
  const instance = await workflowExecutor.startWorkflow(em, {
    workflowId,
    correlationKey,
    initialContext,
    metadata: initiatedBy ? { initiatedBy } : undefined,
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
  })
  setImmediate(() => {
    void (async () => {
      try {
        const runContainer: AwilixContainer = await createRequestContainer()
        const runEm = runContainer.resolve<EntityManager>('em')
        await workflowExecutor.executeWorkflow(runEm, runContainer, instance.id, initiatedBy ? { userId: initiatedBy } : undefined)
      } catch (error) {
        logger.error('NDA review run execution failed', { err: error, instanceId: instance.id })
        getTelemetryRuntime()?.reportError(error, { module: 'legal_review', code: 'legal_review.review_run_failed' })
      }
    })()
  })
  return { id: instance.id }
}
