import type { EntityManager } from '@mikro-orm/postgresql'
import { z } from 'zod'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { getTelemetryRuntime } from '@open-mercato/shared/lib/telemetry/runtime'
import { startNdaReviewForMatter } from '../lib/startReview'
import { startNdaReviewRunInProcess } from '../lib/reviewRunner'

export const metadata = {
  event: 'legal_review.matter.created',
  persistent: true,
  id: 'legal_review:matter-created-start-review',
}

const logger = createLogger('legal_review').child({ component: 'matter-created-start-review' })

const matterCreatedPayloadSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  organizationId: z.string().uuid(),
})

type ResolverContext = {
  resolve: <T = unknown>(name: string) => T
}

/**
 * Starts the NDA review workflow as soon as a legal matter is created, so the
 * reviewer agent's findings land on the document without a manual run.
 * Matters attached to a legal case are skipped: case documents are reviewed on
 * demand with "Run AI review" (`legal_review.matter.start_review`).
 */
export default async function handleMatterCreated(payload: unknown, ctx: ResolverContext): Promise<void> {
  const parsed = matterCreatedPayloadSchema.safeParse(payload)
  if (!parsed.success) return
  const { id, tenantId, organizationId } = parsed.data
  try {
    const em = ctx.resolve<EntityManager>('em').fork()
    const result = await startNdaReviewForMatter(em, { tenantId, organizationId }, id, startNdaReviewRunInProcess, {
      skipCaseMatters: true,
    })
    if (result.started) {
      logger.info('started NDA review run for legal matter', { matterId: id, instanceId: result.instanceId })
    }
  } catch (error) {
    logger.error('could not start NDA review run for legal matter', { err: error, matterId: id })
    getTelemetryRuntime()?.reportError(error, { module: 'legal_review', code: 'legal_review.review_start_failed' })
  }
}
