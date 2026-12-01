import type { EntityManager } from '@mikro-orm/postgresql'
import type { ModuleCli } from '@open-mercato/shared/modules/registry'
import { createRequestContainer } from '@open-mercato/shared/lib/di/container'
import { ensureRoles } from '@open-mercato/core/modules/auth/lib/setup-app'
import { BIZDEV_ROLE_NAMES } from './lib/roles'
import { seedBizdevPlaybooks } from './lib/seeds'

function parseArgs(rest: string[]): Record<string, string> {
  const args: Record<string, string> = {}
  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index]
    if (!token?.startsWith('--')) continue
    const [rawKey, inlineValue] = token.slice(2).split('=', 2)
    if (inlineValue !== undefined) {
      args[rawKey] = inlineValue
      continue
    }
    const next = rest[index + 1]
    if (next && !next.startsWith('--')) {
      args[rawKey] = next
      index += 1
    } else {
      args[rawKey] = 'true'
    }
  }
  return args
}

const seedDemo: ModuleCli = {
  command: 'demo:seed',
  async run(rest) {
    const args = parseArgs(rest)
    const tenantId = args.tenant ?? args.tenantId
    const organizationId = args.org ?? args.organizationId
    if (!tenantId || !organizationId) {
      console.error('Usage: mercato bizdev_playbooks demo:seed --tenant <tenantId> --org <organizationId>')
      return
    }
    const container = await createRequestContainer()
    const em = (container.resolve('em') as EntityManager).fork()
    await ensureRoles(em, { tenantId, roleNames: [...BIZDEV_ROLE_NAMES] })
    await seedBizdevPlaybooks(em, { tenantId, organizationId })
    console.log(`Ensured roles ${BIZDEV_ROLE_NAMES.join(', ')} and seeded the demo strategy and hooks. Run "mercato auth sync-role-acls" next.`)
  },
}

const commands: ModuleCli[] = [seedDemo]

export default commands
