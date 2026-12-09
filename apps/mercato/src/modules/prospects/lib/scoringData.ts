import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import { findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { Prospect, ProspectCompanyFact, ProspectSeat, ProspectTeamConnection } from '../data/entities'
import { WELL_KNOWN_FACT_KEYS, type ConnectionStrength } from '../data/constants'
import { loadCrmCompanies, loadCrmPeople, type CrmCompany, type CrmPerson, type CrmScope } from './crm'
import { isTriggerFactKey, parseHeadcount } from './rules'
import { resolveCountryCode, type ScoringConnection, type ScoringTriggerFact } from './scorer'

export type ConfirmedFact = {
  id: string
  key: string
  value: string
  observedAt: string
  sourceUrl: string
  strategyId: string | null
}

export type ProspectScoringData = {
  prospect: Prospect
  company: CrmCompany | null
  person: CrmPerson | null
  facts: ConfirmedFact[]
  seatTitle: string | null
  connections: ScoringConnection[]
  resolvedCompany: { industry: string | null; headcount: number | null; country: string | null }
  triggerFacts: ScoringTriggerFact[]
}

function latestByKey(facts: ConfirmedFact[]): Map<string, ConfirmedFact> {
  const byKey = new Map<string, ConfirmedFact>()
  for (const fact of facts) {
    const current = byKey.get(fact.key)
    if (!current || fact.observedAt > current.observedAt) byKey.set(fact.key, fact)
  }
  return byKey
}

export function resolveCompanyAttributes(
  facts: ConfirmedFact[],
  company: CrmCompany | null,
): { industry: string | null; headcount: number | null; country: string | null } {
  const byKey = latestByKey(facts)
  const industry = byKey.get(WELL_KNOWN_FACT_KEYS.industry)?.value ?? company?.industry ?? null
  const headcount =
    parseHeadcount(byKey.get(WELL_KNOWN_FACT_KEYS.headcount)?.value ?? null) ?? company?.headcount ?? null
  const country = byKey.get(WELL_KNOWN_FACT_KEYS.hqCountry)?.value ?? null
  return { industry, headcount, country: resolveCountryCode(country) }
}

export async function loadConfirmedFacts(
  em: EntityManager,
  scope: CrmScope,
  companyIds: readonly string[],
): Promise<ProspectCompanyFact[]> {
  const unique = Array.from(new Set(companyIds))
  if (unique.length === 0) return []
  return findWithDecryption(
    em,
    ProspectCompanyFact,
    {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      customerCompanyId: { $in: unique },
      status: 'confirmed',
      deletedAt: null,
    } as FilterQuery<ProspectCompanyFact>,
    { orderBy: { observedAt: 'desc' } },
    scope,
  )
}

export async function loadConnectionsForPeople(
  em: EntityManager,
  scope: CrmScope,
  personIds: readonly string[],
): Promise<ProspectTeamConnection[]> {
  const unique = Array.from(new Set(personIds))
  if (unique.length === 0) return []
  return findWithDecryption(
    em,
    ProspectTeamConnection,
    {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      customerPersonId: { $in: unique },
      deletedAt: null,
    } as FilterQuery<ProspectTeamConnection>,
    {},
    scope,
  )
}

export function strongestStrengthFor(
  connections: readonly ProspectTeamConnection[],
  userId: string | null,
  personId: string,
): ConnectionStrength | null {
  if (!userId) return null
  const ranks: Record<ConnectionStrength, number> = { knows_well: 3, knows: 2, met: 1 }
  let best: ConnectionStrength | null = null
  for (const connection of connections) {
    if (connection.userId !== userId || connection.customerPersonId !== personId) continue
    if (!best || ranks[connection.strength] > ranks[best]) best = connection.strength
  }
  return best
}

export async function loadScoringData(
  em: EntityManager,
  scope: CrmScope,
  prospects: readonly Prospect[],
): Promise<ProspectScoringData[]> {
  if (prospects.length === 0) return []
  const companyIds = prospects.map((prospect) => prospect.customerCompanyId)
  const personIds = prospects.map((prospect) => prospect.customerPersonId)
  const [companies, people, facts, seats, connections] = await Promise.all([
    loadCrmCompanies(em, scope, companyIds),
    loadCrmPeople(em, scope, personIds),
    loadConfirmedFacts(em, scope, companyIds),
    findWithDecryption(
      em,
      ProspectSeat,
      {
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
        customerPersonId: { $in: Array.from(new Set(personIds)) },
        deletedAt: null,
      } as FilterQuery<ProspectSeat>,
      {},
      scope,
    ),
    loadConnectionsForPeople(em, scope, personIds),
  ])
  return prospects.map((prospect) => {
    const prospectFacts: ConfirmedFact[] = facts
      .filter(
        (fact) =>
          fact.customerCompanyId === prospect.customerCompanyId &&
          (fact.strategyId === null || fact.strategyId === undefined || fact.strategyId === prospect.strategyId),
      )
      .map((fact) => ({
        id: fact.id,
        key: fact.key,
        value: fact.value,
        observedAt: String(fact.observedAt),
        sourceUrl: fact.sourceUrl,
        strategyId: fact.strategyId ?? null,
      }))
    const company = companies.get(prospect.customerCompanyId) ?? null
    const seat = seats.find(
      (entry) =>
        entry.customerPersonId === prospect.customerPersonId &&
        entry.customerCompanyId === prospect.customerCompanyId &&
        entry.strategyId === prospect.strategyId,
    )
    return {
      prospect,
      company,
      person: people.get(prospect.customerPersonId) ?? null,
      facts: prospectFacts,
      seatTitle: seat?.seatTitle ?? null,
      connections: connections
        .filter((connection) => connection.customerPersonId === prospect.customerPersonId)
        .map((connection) => ({ userId: connection.userId, strength: connection.strength, source: connection.source })),
      resolvedCompany: resolveCompanyAttributes(prospectFacts, company),
      triggerFacts: prospectFacts
        .filter((fact) => isTriggerFactKey(fact.key))
        .map((fact) => ({ key: fact.key, observedAt: fact.observedAt })),
    }
  })
}
