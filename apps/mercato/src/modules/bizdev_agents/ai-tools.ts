import { z } from 'zod'
import type { EntityManager } from '@mikro-orm/postgresql'
import { defineAiTool } from '@open-mercato/ai-assistant/modules/ai_assistant/lib/ai-tool-definition'
import type { AiToolDefinition, McpToolContext } from '@open-mercato/ai-assistant/modules/ai_assistant/lib/types'
import { buildResearchInput, loadStrategyBrief } from './lib/context'
import { loadCompanyProfiles, resolvePeers } from './lib/peers'

type ToolScope = { tenantId: string; organizationId: string }

function requireToolScope(context: Pick<McpToolContext, 'tenantId' | 'organizationId'>): ToolScope {
  const tenantId = typeof context.tenantId === 'string' ? context.tenantId.trim() : ''
  const organizationId = typeof context.organizationId === 'string' ? context.organizationId.trim() : ''
  if (!tenantId || !organizationId) {
    throw new Error('[internal] bizdev_agents AI tools require a tenant- and organization-scoped context')
  }
  return { tenantId, organizationId }
}

const getStrategyInput = z.object({ strategyId: z.string().uuid() })

const getStrategyTool: AiToolDefinition = defineAiTool<unknown, unknown>({
  name: 'bizdev_agents.get_strategy',
  displayName: 'BizDev agents — strategy targeting brief',
  description:
    'Return the published version of one BizDev strategy as a compact targeting brief: segment, industries, size, geographies, target seats and dated triggers. Read-only; used by the company scout.',
  tags: ['read', 'bizdev_agents'],
  isMutation: false,
  requiredFeatures: ['bizdev_playbooks.strategies.view'],
  inputSchema: getStrategyInput,
  async handler(rawInput, context) {
    const input = getStrategyInput.parse(rawInput)
    const scope = requireToolScope(context)
    const brief = await loadStrategyBrief(resolvePeers(context.container), scope, input.strategyId)
    return brief ? { found: true, strategy: brief } : { found: false }
  },
})

const getCompanyContextInput = z.object({
  companyId: z.string().uuid(),
  strategyId: z.string().uuid().optional(),
})

const getCompanyContextTool: AiToolDefinition = defineAiTool<unknown, unknown>({
  name: 'bizdev_agents.get_company_context',
  displayName: 'BizDev agents — company research context',
  description:
    'Return one CRM company with its prospect profile, the facts already recorded (confirmed or likely) and the strategy targeting (seats, trigger keys) so research does not repeat known facts. Read-only; used by the company researcher.',
  tags: ['read', 'bizdev_agents'],
  isMutation: false,
  requiredFeatures: ['prospects.view'],
  inputSchema: getCompanyContextInput,
  async handler(rawInput, context) {
    const input = getCompanyContextInput.parse(rawInput)
    const scope = requireToolScope(context)
    const em = (context.container.resolve('em') as EntityManager).fork()
    const profiles = await loadCompanyProfiles(em, scope, { customerCompanyId: input.companyId })
    const strategyId = input.strategyId ?? profiles[0]?.strategyId ?? null
    if (!strategyId) return { found: false }
    const brief = await loadStrategyBrief(resolvePeers(context.container), scope, strategyId)
    if (!brief) return { found: false }
    const research = await buildResearchInput(em, scope, input.companyId, brief)
    if (!research) return { found: false }
    return {
      found: true,
      ...research,
      profiles: profiles.map((profile) => ({
        strategyId: profile.strategyId,
        source: profile.source,
        researchStatus: profile.researchStatus,
        discoveryReason: profile.discoveryReason ?? null,
      })),
    }
  },
})

export const aiTools: AiToolDefinition[] = [getStrategyTool, getCompanyContextTool]

export default aiTools
