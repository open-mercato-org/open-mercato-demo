import type { AwilixContainer } from 'awilix'
import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import { parseBooleanToken } from '@open-mercato/shared/lib/boolean'
import { createModelFactory } from '@open-mercato/ai-assistant/modules/ai_assistant/lib/model-factory'
import type { McpToolContext } from '@open-mercato/ai-assistant/modules/ai_assistant/lib/types'
import { resolveAgentPrincipal } from '@open-mercato/enterprise/modules/agent_orchestrator/lib/identity/agentPrincipalService'
import { resolveWebSearchSettings } from '@open-mercato/enterprise/modules/agent_orchestrator/lib/webSearch/policy'
import { webFetchTool, webSearchTool } from '@open-mercato/enterprise/modules/agent_orchestrator/lib/webSearch/tools'
import { BizdevStrategy } from '../../bizdev_playbooks/data/entities'
import { AGENT_FORBIDDEN_FEATURES, BIZDEV_AGENT_IDS, LINKEDIN_DENY_DOMAINS, PROCESS_KEYS, WORKFLOW_COMMAND_IDS, writerPrincipalId } from '../data/constants'
import { AGENT_PRINCIPAL_FEATURES } from './principals'
import { findBizdevProcessDefinition } from './processSeed'
import { resolvePeers, tryResolve, type BizdevScope } from './peers'
import { readEnabledWorkflowCommandIds, type WorkflowCommandConfigService } from '@open-mercato/core/modules/workflows/lib/workflow-command-settings'

export type PreflightCheck = { key: string; label: string; ok: boolean; detail: string }

export type PreflightDeps = {
  checkLlm: () => Promise<{ ok: boolean; detail: string }>
  checkWebResearch: () => Promise<{ ok: boolean; detail: string; denyLinkedIn: boolean }>
  liveSearch: () => Promise<{ ok: boolean; detail: string; firstUrl: string | null }>
  liveFetch: (url: string) => Promise<{ ok: boolean; detail: string }>
  checkPrincipals: () => Promise<Array<{ agentId: string; ok: boolean; detail: string }>>
  checkWorkers: () => Promise<{ ok: boolean; detail: string }>
  checkSeeds: () => Promise<{ ok: boolean; detail: string }>
  checkProcesses: () => Promise<{ ok: boolean; detail: string }>
}

const SECRET_PATTERN = /(sk-[a-z0-9_-]{6,}|tvly-[a-z0-9_-]{6,}|fc-[a-z0-9_-]{6,}|[a-f0-9]{32,})/gi

export function redactSecrets(text: string): string {
  return text.replace(SECRET_PATTERN, '[redacted]')
}

async function safely<T>(fn: () => Promise<T>, fallback: (error: string) => T): Promise<T> {
  try {
    return await fn()
  } catch (err) {
    return fallback(err instanceof Error ? err.message : String(err))
  }
}

export async function runPreflight(deps: PreflightDeps): Promise<PreflightCheck[]> {
  const checks: PreflightCheck[] = []
  const push = (key: string, label: string, ok: boolean, detail: string) => checks.push({ key, label, ok, detail: redactSecrets(detail) })
  const llm = await safely(deps.checkLlm, (error) => ({ ok: false, detail: error }))
  push('llm', 'LLM provider and model configured', llm.ok, llm.detail)
  const web = await safely(deps.checkWebResearch, (error) => ({ ok: false, detail: error, denyLinkedIn: false }))
  push('web_research', 'Web-research adapter configured', web.ok, web.detail)
  push(
    'web_deny_linkedin',
    'web_fetch denylist blocks linkedin.com',
    web.denyLinkedIn,
    web.denyLinkedIn ? 'linkedin.com is denied' : 'Set OM_WEB_SEARCH_DENY_DOMAINS=linkedin.com (or add it at Agents → Web search); results are also filtered in code.',
  )
  const search = await safely(deps.liveSearch, (error) => ({ ok: false, detail: error, firstUrl: null as string | null }))
  push('live_search', 'One live web search', search.ok, search.detail)
  const fetched = await safely(() => deps.liveFetch(search.firstUrl ?? 'https://example.com'), (error) => ({ ok: false, detail: error }))
  push('live_fetch', 'One live web fetch', fetched.ok, fetched.detail)
  const principals = await safely(deps.checkPrincipals, (error) => [{ agentId: 'principals', ok: false, detail: error }])
  for (const principal of principals) push(`principal:${principal.agentId}`, `Agent principal ${principal.agentId}`, principal.ok, principal.detail)
  const workers = await safely(deps.checkWorkers, (error) => ({ ok: false, detail: error }))
  push('workers', 'Queue workers running', workers.ok, workers.detail)
  const processes = await safely(deps.checkProcesses, (error) => ({ ok: false, detail: error }))
  push('processes', 'Processes and workflow commands seeded', processes.ok, processes.detail)
  const seeds = await safely(deps.checkSeeds, (error) => ({ ok: false, detail: error }))
  push('seeds', 'Demo seeds present (published strategy, Live hooks)', seeds.ok, seeds.detail)
  return checks
}

export function formatPreflight(checks: readonly PreflightCheck[]): string {
  const lines = checks.map((check) => `${check.ok ? '✓' : '✗'} ${check.label}${check.detail ? ` — ${check.detail}` : ''}`)
  const failed = checks.filter((check) => !check.ok).length
  lines.push(failed === 0 ? 'All checks passed.' : `${failed} check(s) failed.`)
  return lines.join('\n')
}

type RbacLike = {
  userHasAllFeatures: (userId: string, required: string[], scope: { tenantId: string | null; organizationId: string | null }) => Promise<boolean>
  loadAcl: (userId: string, scope: { tenantId: string | null; organizationId: string | null }) => Promise<{ features: string[]; isSuperAdmin: boolean }>
}

export function createPreflightDeps(container: AwilixContainer, scope: BizdevScope, env: NodeJS.ProcessEnv = process.env): PreflightDeps {
  const toolContext = (): McpToolContext => ({
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    userId: null,
    container,
    userFeatures: ['agent_orchestrator.web_search', 'agent_orchestrator.web_fetch'],
    isSuperAdmin: false,
  })
  const em = () => (container.resolve('em') as EntityManager).fork()
  return {
    async checkLlm() {
      const resolution = createModelFactory(container).resolveModel({ moduleId: 'agent_orchestrator' })
      return { ok: true, detail: `provider ${resolution.providerId}, model ${resolution.modelId}` }
    },
    async checkWebResearch() {
      const settings = await resolveWebSearchSettings(container, scope.tenantId, env)
      const enabled = settings.policy.adapters.filter((adapter) => adapter.enabled !== false).map((adapter) => adapter.id)
      const denyLinkedIn = LINKEDIN_DENY_DOMAINS.every((domain) => settings.guardrails.denyDomains.includes(domain))
      return {
        ok: enabled.length > 0,
        detail: enabled.length > 0 ? `adapters: ${enabled.join(', ')} (${settings.source} policy)` : 'no adapter enabled — set OM_WEB_SEARCH_ADAPTERS',
        denyLinkedIn,
      }
    },
    async liveSearch() {
      const outcome = (await webSearchTool.handler({ query: 'logistics company Germany fleet expansion', limit: 3 }, toolContext())) as {
        ok: boolean
        results?: Array<{ url: string }>
        error?: string
      }
      const count = outcome.results?.length ?? 0
      return { ok: outcome.ok && count > 0, detail: outcome.ok ? `${count} result(s)` : outcome.error ?? 'search failed', firstUrl: outcome.results?.[0]?.url ?? null }
    },
    async liveFetch(url) {
      const outcome = (await webFetchTool.handler({ url }, toolContext())) as { ok: boolean; error?: string; text?: string; url?: string }
      return { ok: outcome.ok, detail: outcome.ok ? `fetched ${new URL(outcome.url ?? url).hostname}` : outcome.error ?? 'fetch failed' }
    },
    async checkPrincipals() {
      const rbac = tryResolve<RbacLike>(container, 'rbacService')
      const results: Array<{ agentId: string; ok: boolean; detail: string }> = []
      for (const agentId of BIZDEV_AGENT_IDS) {
        const principal = await resolveAgentPrincipal(container, scope, writerPrincipalId(agentId))
        if (!principal || !principal.enabled) {
          results.push({ agentId, ok: false, detail: 'not provisioned — run `yarn mercato bizdev_agents setup-process`' })
          continue
        }
        const required = AGENT_PRINCIPAL_FEATURES[agentId]
        const hasAll = rbac ? await rbac.userHasAllFeatures(principal.userId, [...required], scope) : false
        const acl = rbac ? await rbac.loadAcl(principal.userId, scope) : { features: [], isSuperAdmin: false }
        const forbidden = acl.features.filter((feature) => AGENT_FORBIDDEN_FEATURES.some((entry) => entry === feature) || feature === '*')
        const ok = hasAll && forbidden.length === 0 && !acl.isSuperAdmin
        results.push({
          agentId,
          ok,
          detail: ok ? `${required.length} features, none forbidden` : forbidden.length > 0 ? `holds forbidden features: ${forbidden.join(', ')}` : 'missing required features',
        })
      }
      return results
    },
    async checkWorkers() {
      const autoSpawn = parseBooleanToken(env.AUTO_SPAWN_WORKERS)
      const strategy = env.QUEUE_STRATEGY ?? 'local'
      return autoSpawn === true
        ? { ok: true, detail: `AUTO_SPAWN_WORKERS=true, queue strategy ${strategy}` }
        : { ok: false, detail: `AUTO_SPAWN_WORKERS is not true (queue strategy ${strategy}); start the workers or set AUTO_SPAWN_WORKERS=true` }
    },
    async checkProcesses() {
      const forked = em()
      const missing: string[] = []
      for (const process of PROCESS_KEYS) {
        if (!(await findBizdevProcessDefinition(forked, scope, process))) missing.push(process)
      }
      const configService = tryResolve<WorkflowCommandConfigService>(container, 'moduleConfigService')
      const enabled = await readEnabledWorkflowCommandIds(configService, scope.tenantId)
      const disabled = WORKFLOW_COMMAND_IDS.filter((commandId) => !enabled?.includes(commandId))
      const ok = missing.length === 0 && disabled.length === 0
      const parts = [missing.length ? `missing processes: ${missing.join(', ')}` : 'processes seeded', disabled.length ? `commands not enabled: ${disabled.join(', ')}` : 'commands enabled']
      return { ok, detail: parts.join('; ') }
    },
    async checkSeeds() {
      const forked = em()
      const strategies = await forked.find(
        BizdevStrategy,
        { tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null, currentVersionId: { $ne: null } } as FilterQuery<BizdevStrategy>,
        { limit: 50 },
      )
      const hooks = await resolvePeers(container).playbooks.listLiveHooks(scope)
      const ok = strategies.length > 0 && hooks.length > 0
      return { ok, detail: `${strategies.length} published strateg${strategies.length === 1 ? 'y' : 'ies'}, ${hooks.length} Live hook(s)` }
    },
  }
}
