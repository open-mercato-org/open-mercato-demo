import type { AwilixContainer } from 'awilix'
import type { EntityManager } from '@mikro-orm/postgresql'
import type { ModuleCli } from '@open-mercato/shared/modules/registry'
import { createRequestContainer } from '@open-mercato/shared/lib/di/container'
import { seedEvalsArgsSchema } from './data/validators'
import { seedBizdevEvals } from './lib/evals'
import { createPreflightDeps, formatPreflight, runPreflight } from './lib/preflight'
import { ensureBizdevProcesses } from './lib/processSeed'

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

function readScope(rest: string[], usage: string): { tenantId: string; organizationId: string } | null {
  const args = parseArgs(rest)
  const parsed = seedEvalsArgsSchema.safeParse({
    tenantId: args.tenant ?? args.tenantId,
    organizationId: args.org ?? args.organizationId,
  })
  if (!parsed.success) {
    console.error(usage)
    return null
  }
  return parsed.data
}

const setupProcess: ModuleCli = {
  command: 'setup-process',
  async run(rest) {
    const scope = readScope(rest, 'Usage: mercato bizdev_agents setup-process --tenant <tenantId> --org <organizationId>')
    if (!scope) return
    const container = (await createRequestContainer()) as AwilixContainer
    const em = (container.resolve('em') as EntityManager).fork()
    const result = await ensureBizdevProcesses(container, em, scope)
    console.log(`[bizdev_agents] processes: ${Object.entries(result.processes).map(([key, id]) => `${key}=${id ?? 'not seeded'}`).join(', ')}`)
    console.log(`[bizdev_agents] agent principals: ${result.principals.map((entry) => entry.agentId).join(', ')}`)
    console.log(`[bizdev_agents] workflow-safe commands enabled: ${result.enabledCommands ? 'yes' : 'unavailable'}`)
    console.log(`[bizdev_agents] linkedin.com deny list: ${result.denyDomains}`)
  },
}

const seedEvals: ModuleCli = {
  command: 'seed-evals',
  async run(rest) {
    const scope = readScope(rest, 'Usage: mercato bizdev_agents seed-evals --tenant <tenantId> --org <organizationId>')
    if (!scope) return
    const container = (await createRequestContainer()) as AwilixContainer
    const em = (container.resolve('em') as EntityManager).fork()
    const result = await seedBizdevEvals(em, scope)
    console.log(
      `[bizdev_agents] eval assertions created ${result.assertionsCreated}, eval cases created ${result.casesCreated} (status draft — approve them in Agents → Eval cases), skipped ${result.skipped}`,
    )
  },
}

const demoPreflight: ModuleCli = {
  command: 'demo:preflight',
  async run(rest) {
    const scope = readScope(rest, 'Usage: mercato bizdev_agents demo:preflight --tenant <tenantId> --org <organizationId>')
    if (!scope) return
    const container = (await createRequestContainer()) as AwilixContainer
    const checks = await runPreflight(createPreflightDeps(container, scope))
    console.log(formatPreflight(checks))
    if (checks.some((check) => !check.ok)) process.exitCode = 1
  },
}

const commands: ModuleCli[] = [setupProcess, seedEvals, demoPreflight]

export default commands
