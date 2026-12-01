import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import type { ModuleCli } from '@open-mercato/shared/modules/registry'
import type { CommandBus } from '@open-mercato/shared/lib/commands'
import { createRequestContainer } from '@open-mercato/shared/lib/di/container'
import { findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { Prospect } from './data/entities'
import { RESCORE_BATCH_SIZE } from './data/constants'
import { buildSystemCommandContext } from './commands/shared'
import type { RescoreSummary } from './lib/rescore'

const logger = createLogger('prospects').child({ component: 'cli' })
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function parseCliArgs(rest: string[]): Record<string, string | boolean> {
  const args: Record<string, string | boolean> = {}
  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index]
    if (!token || !token.startsWith('--')) continue
    const [key, inlineValue] = token.replace(/^--/, '').split('=')
    if (inlineValue !== undefined) {
      args[key] = inlineValue
      continue
    }
    const next = rest[index + 1]
    if (next && !next.startsWith('--')) {
      args[key] = next
      index += 1
    } else {
      args[key] = true
    }
  }
  return args
}

function readUuid(args: Record<string, string | boolean>, ...keys: string[]): string | null {
  for (const key of keys) {
    const value = args[key]
    if (typeof value === 'string' && UUID_PATTERN.test(value)) return value
  }
  return null
}

const rescore: ModuleCli = {
  command: 'rescore',
  async run(rest) {
    const args = parseCliArgs(rest)
    const tenantId = readUuid(args, 'tenant', 'tenantId')
    const organizationId = readUuid(args, 'org', 'organizationId')
    const strategyId = readUuid(args, 'strategy', 'strategyId')
    if (!tenantId || !organizationId) {
      logger.error('Usage: yarn mercato prospects rescore --tenant <uuid> --org <uuid> [--strategy <uuid>]')
      process.exitCode = 1
      return
    }
    const scope = { tenantId, organizationId }
    const container = await createRequestContainer()
    const em = (container.resolve('em') as EntityManager).fork()
    const prospects = await findWithDecryption(
      em,
      Prospect,
      { ...scope, deletedAt: null, ...(strategyId ? { strategyId } : {}) } as FilterQuery<Prospect>,
      { orderBy: { id: 'asc' } },
      scope,
    )
    const ids = prospects.map((prospect) => prospect.id)
    const commandBus = container.resolve('commandBus') as CommandBus
    const ctx = buildSystemCommandContext(container, scope)
    let scored = 0
    let skipped = 0
    for (let offset = 0; offset < ids.length; offset += RESCORE_BATCH_SIZE) {
      const { result } = await commandBus.execute<Record<string, unknown>, RescoreSummary>('prospects.prospect.rescore', {
        input: { ...scope, prospectIds: ids.slice(offset, offset + RESCORE_BATCH_SIZE) },
        ctx,
      })
      scored += result.scored
      skipped += result.skipped
    }
    logger.info('Prospects re-scored', { tenantId, organizationId, strategyId, total: ids.length, scored, skipped })
  },
}

const commands: ModuleCli[] = [rescore]

export default commands
