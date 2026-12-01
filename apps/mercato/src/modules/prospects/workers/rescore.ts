import type { JobContext, QueuedJob, WorkerMeta } from '@open-mercato/queue'
import { createRequestContainer } from '@open-mercato/shared/lib/di/container'
import type { ProgressService } from '@open-mercato/core/modules/progress/lib/progressService'
import { PROSPECTS_RESCORE_QUEUE } from '../data/constants'
import { runStrategyRescore, type RescoreStrategyJobPayload } from '../lib/jobs'

export const metadata: WorkerMeta = {
  queue: PROSPECTS_RESCORE_QUEUE,
  id: 'prospects:rescore',
  concurrency: 1,
}

export default async function handle(job: QueuedJob<RescoreStrategyJobPayload>, _ctx: JobContext): Promise<void> {
  const container = await createRequestContainer()
  try {
    await runStrategyRescore(container, job.payload)
  } catch (error) {
    if (job.payload.progressJobId) {
      const progressService = container.resolve('progressService') as ProgressService
      await progressService.failJob(
        job.payload.progressJobId,
        { errorMessage: error instanceof Error ? error.message : 'Prospect re-score failed' },
        {
          tenantId: job.payload.scope.tenantId,
          organizationId: job.payload.scope.organizationId,
          userId: job.payload.scope.userId ?? null,
        },
      )
    }
    throw error
  }
}
