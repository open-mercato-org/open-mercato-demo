import type { EntityManager } from '@mikro-orm/postgresql'
import type { Prospect } from '../data/entities'
import type { WarmthLevel } from '../data/constants'
import type { MatchContextBase } from '../../bizdev_playbooks/data/validators'
import { ageInDays, deriveWarmthLevel } from './scorer'
import { isTriggerFactKey } from './rules'
import {
  loadConnectionsForPeople,
  loadScoringData,
  strongestStrengthFor,
  type ProspectScoringData,
} from './scoringData'

export type MatchContext = MatchContextBase

export type ProspectMatchContextResult = {
  strategyId: string
  prospectId: string
  context: MatchContext
  factIds: Record<string, string>
}

const MATCH_FACT_VALUE_MAX = 2000
const MATCH_FACT_KEY_MAX = 200

export function effectiveWarmthLevel(prospect: Prospect, ownerStrength: Parameters<typeof deriveWarmthLevel>[0]): WarmthLevel {
  return prospect.warmthLevel ?? deriveWarmthLevel(ownerStrength)
}

export function buildMatchContext(
  data: ProspectScoringData,
  warmthLevel: WarmthLevel | null,
  now: Date = new Date(),
): { context: MatchContext; factIds: Record<string, string> } {
  const facts: MatchContext['facts'] = {}
  const factIds: Record<string, string> = {}
  const sorted = [...data.facts].sort((left, right) => (left.observedAt < right.observedAt ? 1 : -1))
  for (const fact of sorted) {
    if (facts[fact.key]) continue
    if (fact.key.length > MATCH_FACT_KEY_MAX || fact.value.length > MATCH_FACT_VALUE_MAX) continue
    facts[fact.key] = { value: fact.value, observedAt: fact.observedAt, ageDays: ageInDays(fact.observedAt, now) ?? 0 }
    factIds[fact.key] = fact.id
  }
  const triggers = Object.entries(facts)
    .filter(([key]) => isTriggerFactKey(key))
    .map(([key, value]) => ({ key, ageDays: value.ageDays }))
  return {
    context: {
      company: {
        industry: data.resolvedCompany.industry,
        headcount: data.resolvedCompany.headcount,
        country: data.resolvedCompany.country,
        isCustomer: data.company?.isCustomer ?? false,
      },
      facts,
      triggers,
      person: {
        seat: data.seatTitle ?? data.person?.jobTitle ?? null,
        seniority: data.person?.seniority ?? null,
        warmthLevel,
      },
    },
    factIds,
  }
}

export async function loadMatchContext(
  em: EntityManager,
  scope: { tenantId: string; organizationId: string },
  prospect: Prospect,
  now: Date = new Date(),
): Promise<ProspectMatchContextResult> {
  const [data] = await loadScoringData(em, scope, [prospect])
  const connections = await loadConnectionsForPeople(em, scope, [prospect.customerPersonId])
  const ownerUserId = data.person?.ownerUserId ?? prospect.ownerUserId ?? null
  const warmthLevel = effectiveWarmthLevel(
    prospect,
    strongestStrengthFor(connections, ownerUserId, prospect.customerPersonId),
  )
  const { context, factIds } = buildMatchContext(data, warmthLevel, now)
  return { strategyId: prospect.strategyId, prospectId: prospect.id, context, factIds }
}
