import type { AwilixContainer } from 'awilix'
import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import { provisionAgentPrincipal } from '@open-mercato/enterprise/modules/agent_orchestrator/lib/identity/agentPrincipalService'
import { AgentPrincipal } from '@open-mercato/enterprise/modules/agent_orchestrator/data/entities'
import { PROSPECTS_AGENT_FEATURES } from '../../prospects/data/constants'
import { OUTREACH_AGENT_FEATURES } from '../../outreach/setup'
import {
  AGENT_FORBIDDEN_FEATURES,
  AGENT_READ_FEATURES,
  BIZDEV_AGENT_IDS,
  COMPANY_RESEARCHER_AGENT_ID,
  COMPANY_SCOUT_AGENT_ID,
  MESSAGE_DRAFTER_AGENT_ID,
  WEB_FETCH_FEATURE,
  WEB_SEARCH_FEATURE,
  writerPrincipalId,
  type BizdevAgentId,
} from '../data/constants'
import type { BizdevScope } from './peers'

const PROSPECTS_AGENT_WRITE = PROSPECTS_AGENT_FEATURES.filter((feature) => feature !== 'prospects.view')

function pick(features: readonly string[], allowed: readonly string[]): string[] {
  return features.filter((feature) => allowed.includes(feature))
}

export const AGENT_PRINCIPAL_FEATURES: Record<BizdevAgentId, string[]> = {
  [COMPANY_SCOUT_AGENT_ID]: [
    ...AGENT_READ_FEATURES,
    ...pick(PROSPECTS_AGENT_WRITE, ['prospects.companies.manage']),
    WEB_SEARCH_FEATURE,
    WEB_FETCH_FEATURE,
  ],
  [COMPANY_RESEARCHER_AGENT_ID]: [
    ...AGENT_READ_FEATURES,
    ...pick(PROSPECTS_AGENT_WRITE, ['prospects.facts.manage', 'prospects.seats.manage']),
    WEB_SEARCH_FEATURE,
    WEB_FETCH_FEATURE,
  ],
  [MESSAGE_DRAFTER_AGENT_ID]: [...AGENT_READ_FEATURES, ...OUTREACH_AGENT_FEATURES.filter((feature) => feature !== 'outreach.view')],
}

export const AGENT_DISPLAY_NAMES: Record<BizdevAgentId, string> = {
  [COMPANY_SCOUT_AGENT_ID]: 'Agent company_scout',
  [COMPANY_RESEARCHER_AGENT_ID]: 'Agent company_researcher',
  [MESSAGE_DRAFTER_AGENT_ID]: 'Agent message_drafter',
}

export function assertLeastPrivilege(features: readonly string[]): string[] {
  return features.filter((feature) => AGENT_FORBIDDEN_FEATURES.some((forbidden) => forbidden === feature) || feature.endsWith('.*') || feature === '*')
}

export async function provisionBizdevAgentPrincipals(
  container: AwilixContainer,
  scope: BizdevScope,
): Promise<Array<{ agentId: BizdevAgentId; userId: string }>> {
  const provisioned: Array<{ agentId: BizdevAgentId; userId: string }> = []
  for (const agentId of BIZDEV_AGENT_IDS) {
    const roleFeatures = Array.from(new Set(AGENT_PRINCIPAL_FEATURES[agentId]))
    const principal = await provisionAgentPrincipal(container, scope, {
      agentDefinitionId: writerPrincipalId(agentId),
      displayName: AGENT_DISPLAY_NAMES[agentId],
      roleFeatures,
      credentialMode: 'internal',
    })
    provisioned.push({ agentId, userId: principal.userId })
  }
  await unbindRunPrincipals(container, scope)
  return provisioned
}

export async function unbindRunPrincipals(container: AwilixContainer, scope: BizdevScope): Promise<number> {
  const em = (container.resolve('em') as EntityManager).fork()
  const bound = await em.find(AgentPrincipal, {
    organizationId: scope.organizationId,
    agentDefinitionId: { $in: [...BIZDEV_AGENT_IDS] },
    enabled: true,
    deletedAt: null,
  } as FilterQuery<AgentPrincipal>)
  for (const principal of bound) principal.enabled = false
  if (bound.length > 0) await em.flush()
  return bound.length
}
