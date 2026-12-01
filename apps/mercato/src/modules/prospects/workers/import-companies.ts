import type { JobContext, QueuedJob, WorkerMeta } from '@open-mercato/queue'
import { createRequestContainer } from '@open-mercato/shared/lib/di/container'
import type { ProgressService } from '@open-mercato/core/modules/progress/lib/progressService'
import { PROSPECTS_COMPANY_IMPORT_QUEUE } from '../data/constants'
import { runCompanyImport, type CompanyImportJobPayload } from '../lib/jobs'

export const metadata: WorkerMeta = {
  queue: PROSPECTS_COMPANY_IMPORT_QUEUE,
  id: 'prospects:import-companies',
  concurrency: 1,
}

export default async function handle(job: QueuedJob<CompanyImportJobPayload>, _ctx: JobContext): Promise<void> {
  const container = await createRequestContainer()
  try {
    await runCompanyImport(container, job.payload)
  } catch (error) {
    const progressService = container.resolve('progressService') as ProgressService
    await progressService.failJob(
      job.payload.progressJobId,
      { errorMessage: error instanceof Error ? error.message : 'Company import failed' },
      {
        tenantId: job.payload.scope.tenantId,
        organizationId: job.payload.scope.organizationId,
        userId: job.payload.scope.userId,
      },
    )
    throw error
  }
}
