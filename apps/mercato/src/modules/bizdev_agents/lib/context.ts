import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import { findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import type { SerializedStrategyVersion } from '../../bizdev_playbooks/lib/serialization'
import { ProspectCompanyFact } from '../../prospects/data/entities'
import { loadCrmCompanies } from '../../prospects/lib/crm'
import { AGENT_BUDGETS } from '../data/constants'
import { loadCompanyProfiles, type BizdevPeers, type BizdevScope } from './peers'
import { normalizeDomain } from './urls'

export type StrategyBrief = {
  strategyId: string
  name: string
  versionId: string
  versionNumber: number
  segment: string
  industries: string[]
  sizeMin: number | null
  sizeMax: number | null
  geographies: string[]
  targetSeats: string[]
  triggers: Array<{ key: string; label: string; maxAgeDays: number | null }>
  confidenceThreshold: number
}

export function toStrategyBrief(strategy: { id: string; name: string }, version: SerializedStrategyVersion): StrategyBrief {
  const seats = [...version.targetSeats].sort((left, right) => (left.priority ?? 0) - (right.priority ?? 0))
  return {
    strategyId: strategy.id,
    name: strategy.name,
    versionId: version.id,
    versionNumber: version.versionNumber,
    segment: version.segment,
    industries: [...version.industries],
    sizeMin: version.sizeMin,
    sizeMax: version.sizeMax,
    geographies: [...version.geographies],
    targetSeats: seats.map((seat) => seat.title),
    triggers: version.triggers.map((trigger) => ({
      key: trigger.key,
      label: trigger.label,
      maxAgeDays: typeof trigger.maxAgeDays === 'number' ? trigger.maxAgeDays : null,
    })),
    confidenceThreshold: version.confidenceThreshold,
  }
}

export async function loadStrategyBrief(peers: BizdevPeers, scope: BizdevScope, strategyId: string): Promise<StrategyBrief | null> {
  const [strategy, version] = await Promise.all([
    peers.playbooks.getStrategy(scope, strategyId),
    peers.playbooks.getCurrentVersion(scope, strategyId),
  ])
  if (!strategy || !version) return null
  return toStrategyBrief(strategy, version)
}

export type ScoutAgentInput = {
  strategy: Omit<StrategyBrief, 'strategyId' | 'versionId' | 'confidenceThreshold'>
  exclude: { domains: string[]; names: string[] }
  limit: number
}

export async function loadScoutExclusions(em: EntityManager, scope: BizdevScope, strategyId: string): Promise<{ domains: string[]; names: string[] }> {
  const profiles = await loadCompanyProfiles(em, scope, { strategyId })
  const companies = await loadCrmCompanies(em, scope, profiles.map((profile) => profile.customerCompanyId))
  const domains = new Set<string>()
  const names = new Set<string>()
  for (const company of companies.values()) {
    const domain = normalizeDomain(company.domain) ?? normalizeDomain(company.websiteUrl)
    if (domain) domains.add(domain)
    if (company.displayName) names.add(company.displayName)
  }
  return { domains: [...domains].slice(0, 500), names: [...names].slice(0, 500) }
}

export function buildScoutInput(brief: StrategyBrief, exclusions: { domains: string[]; names: string[] }): ScoutAgentInput {
  const { strategyId: _strategyId, versionId: _versionId, confidenceThreshold: _threshold, ...strategy } = brief
  return { strategy, exclude: exclusions, limit: AGENT_BUDGETS.scout.maxCompanies }
}

export type ResearchAgentInput = {
  company: {
    id: string
    name: string | null
    domain: string | null
    websiteUrl: string | null
    industry: string | null
    country: string | null
    headcount: number | null
    knownFacts: Array<{ key: string; value: string; observedAt: string; status: string }>
  }
  strategy: Pick<StrategyBrief, 'targetSeats' | 'triggers' | 'industries' | 'sizeMin' | 'sizeMax' | 'geographies'>
  factKeys: string[]
}

export async function loadKnownFacts(
  em: EntityManager,
  scope: BizdevScope,
  customerCompanyId: string,
): Promise<Array<{ key: string; value: string; observedAt: string; status: string }>> {
  const facts = await findWithDecryption(
    em,
    ProspectCompanyFact,
    {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      customerCompanyId,
      deletedAt: null,
      status: { $in: ['confirmed', 'likely'] },
      supersededByFactId: null,
    } as FilterQuery<ProspectCompanyFact>,
    { orderBy: { observedAt: 'desc' }, limit: 50 },
    scope,
  )
  return facts.map((fact) => ({ key: fact.key, value: fact.value, observedAt: String(fact.observedAt).slice(0, 10), status: fact.status }))
}

export async function buildResearchInput(
  em: EntityManager,
  scope: BizdevScope,
  customerCompanyId: string,
  brief: StrategyBrief,
): Promise<ResearchAgentInput | null> {
  const companies = await loadCrmCompanies(em, scope, [customerCompanyId])
  const company = companies.get(customerCompanyId)
  if (!company) return null
  const knownFacts = await loadKnownFacts(em, scope, customerCompanyId)
  const country = knownFacts.find((fact) => fact.key === 'hq_country')?.value ?? null
  return {
    company: {
      id: customerCompanyId,
      name: company.displayName,
      domain: company.domain,
      websiteUrl: company.websiteUrl,
      industry: company.industry,
      country,
      headcount: company.headcount,
      knownFacts,
    },
    strategy: {
      targetSeats: brief.targetSeats,
      triggers: brief.triggers,
      industries: brief.industries,
      sizeMin: brief.sizeMin,
      sizeMax: brief.sizeMax,
      geographies: brief.geographies,
    },
    factKeys: ['industry', 'headcount', 'hq_country', ...brief.triggers.map((trigger) => trigger.key)],
  }
}
