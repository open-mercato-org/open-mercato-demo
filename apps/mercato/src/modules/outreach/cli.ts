import { z } from 'zod'
import type { ModuleCli } from '@open-mercato/shared/modules/registry'
import { createRequestContainer } from '@open-mercato/shared/lib/di/container'
import { runFollowUpSweep } from './lib/sweepRunner'

function parseArgs(rest: string[]): Record<string, string> {
  const args: Record<string, string> = {}
  for (let index = 0; index < rest.length; index += 1) {
    const arg = rest[index]
    if (!arg || !arg.startsWith('--')) continue
    const [key, inlineValue] = arg.replace(/^--/, '').split('=')
    if (inlineValue !== undefined) {
      args[key] = inlineValue
      continue
    }
    const next = rest[index + 1]
    if (next && !next.startsWith('--')) {
      args[key] = next
      index += 1
    }
  }
  return args
}

const sweepArgsSchema = z.object({
  tenantId: z.string().uuid(),
  organizationId: z.string().uuid(),
  now: z.string().datetime().optional(),
  prospectId: z.string().uuid().optional(),
})

const USAGE = 'Usage: mercato outreach sweep --tenant <tenantId> --org <organizationId> [--now <ISO datetime>] [--prospect <prospectId>]'

const sweep: ModuleCli = {
  command: 'sweep',
  async run(rest) {
    const args = parseArgs(rest)
    const parsed = sweepArgsSchema.safeParse({
      tenantId: args.tenant ?? args.tenantId,
      organizationId: args.org ?? args.organizationId,
      now: args.now,
      prospectId: args.prospect ?? args.prospectId,
    })
    if (!parsed.success) {
      console.error(USAGE)
      return
    }
    const container = await createRequestContainer()
    const now = parsed.data.now ? new Date(parsed.data.now) : new Date()
    const summary = await runFollowUpSweep(
      container,
      { tenantId: parsed.data.tenantId, organizationId: parsed.data.organizationId },
      now,
      parsed.data.prospectId ? { prospectIds: [parsed.data.prospectId] } : {},
    )
    console.log(
      `[outreach] sweep at ${now.toISOString()}: scanned ${summary.scannedProspects}, no-reply ${summary.markedNoReply}, follow-up due ${summary.followUpDue}, on hold ${summary.onHold}, failed ${summary.failed}`,
    )
  },
}

const commands: ModuleCli[] = [sweep]

export default commands
