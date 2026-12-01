import type { JobContext, QueuedJob, WorkerMeta } from '@open-mercato/queue'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { FOLLOW_UP_SWEEP_QUEUE } from '../data/constants'
import { sweepPayloadSchema } from '../data/validators'
import type { Resolver } from '../lib/runtime'
import { runFollowUpSweep } from '../lib/sweepRunner'

const logger = createLogger('outreach').child({ worker: 'follow-up-sweep' })

export const metadata: WorkerMeta = {
  queue: FOLLOW_UP_SWEEP_QUEUE,
  id: 'outreach:follow-up-sweep',
  concurrency: 1,
}

type HandlerContext = JobContext & Resolver & { container?: Resolver }

export default async function handle(job: QueuedJob<unknown>, ctx: HandlerContext): Promise<void> {
  const parsed = sweepPayloadSchema.safeParse(job.payload)
  if (!parsed.success) {
    logger.warn('Ignoring follow-up sweep job with an invalid payload', { issues: parsed.error.issues.length })
    return
  }
  const container: Resolver = ctx.container ?? { resolve: ctx.resolve }
  const now = parsed.data.now ? new Date(parsed.data.now) : new Date()
  await runFollowUpSweep(container, parsed.data.scope, now)
}
