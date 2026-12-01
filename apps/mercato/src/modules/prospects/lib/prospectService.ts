import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import { findOneWithDecryption, findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { Prospect, ProspectCompanyFact } from '../data/entities'
import type {
  Band,
  FactStatus,
  NextAction,
  OutreachState,
  WarmthLevel,
} from '../data/constants'
import { loadMatchContext, type ProspectMatchContextResult } from './context'
import { loadCrmCompanies, loadCrmPeople } from './crm'
import { createPlaybookGateway } from './playbooks'
import type { ScoreBreakdown } from './scorer'

export const PROSPECT_SERVICE_KEY = 'prospectService'

export type ProspectsServiceScope = { tenantId: string; organizationId: string }

export type ProspectSummary = {
  id: string
  strategyId: string
  strategyVersionId: string | null
  customerPersonId: string
  customerCompanyId: string
  personName: string | null
  companyName: string | null
  ownerUserId: string | null
  operatorUserId: string | null
  warmthLevel: WarmthLevel | null
  band: Band | null
  nextAction: NextAction | null
  introUserId: string | null
  fitScore: number | null
  warmthScore: number | null
  timingScore: number | null
  weightedScore: number | null
  outreachState: OutreachState
  breakdown: ScoreBreakdown | null
  scoredAt: string | null
  updatedAt: string | null
}

export type FactSummary = {
  id: string
  customerCompanyId: string
  strategyId: string | null
  key: string
  value: string
  sourceUrl: string
  observedAt: string
  confidence: number | null
  status: FactStatus
}

export type ProspectService = {
  getMatchContext(prospectId: string, scope: ProspectsServiceScope): Promise<ProspectMatchContextResult | null>
  getProspect(prospectId: string, scope: ProspectsServiceScope): Promise<ProspectSummary | null>
  listConfirmedFacts(customerCompanyId: string, scope: ProspectsServiceScope): Promise<FactSummary[]>
  getFacts(factIds: string[], scope: ProspectsServiceScope): Promise<FactSummary[]>
  resolveDeliveryTeam(input: DeliveryTeamInput): Promise<DeliveryTeam>
}

export type DeliveryTeamInput = ProspectsServiceScope & { companyId?: string | null; personId?: string | null }

export type DeliveryTeam = { operatorUserId: string | null; managerUserId: string | null }

function iso(value: Date | string | null | undefined): string | null {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

function toFactSummary(fact: ProspectCompanyFact): FactSummary {
  return {
    id: fact.id,
    customerCompanyId: fact.customerCompanyId,
    strategyId: fact.strategyId ?? null,
    key: fact.key,
    value: fact.value,
    sourceUrl: fact.sourceUrl,
    observedAt: String(fact.observedAt),
    confidence: fact.confidence ?? null,
    status: fact.status,
  }
}

async function findProspect(em: EntityManager, scope: ProspectsServiceScope, id: string): Promise<Prospect | null> {
  return findOneWithDecryption(
    em,
    Prospect,
    { id, tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null } as FilterQuery<Prospect>,
    {},
    scope,
  )
}

export function createProspectService(
  getEm: () => EntityManager,
  getContainer: () => { resolve: <T = unknown>(name: string) => T },
): ProspectService {
  return {
    async getMatchContext(prospectId, scope) {
      const em = getEm().fork()
      const prospect = await findProspect(em, scope, prospectId)
      if (!prospect) return null
      return loadMatchContext(em, scope, prospect)
    },
    async getProspect(prospectId, scope) {
      const em = getEm().fork()
      const prospect = await findProspect(em, scope, prospectId)
      if (!prospect) return null
      const [people, companies] = await Promise.all([
        loadCrmPeople(em, scope, [prospect.customerPersonId]),
        loadCrmCompanies(em, scope, [prospect.customerCompanyId]),
      ])
      const person = people.get(prospect.customerPersonId)
      return {
        id: prospect.id,
        strategyId: prospect.strategyId,
        strategyVersionId: prospect.strategyVersionId ?? null,
        customerPersonId: prospect.customerPersonId,
        customerCompanyId: prospect.customerCompanyId,
        personName: person?.displayName ?? null,
        companyName: companies.get(prospect.customerCompanyId)?.displayName ?? null,
        ownerUserId: person?.ownerUserId ?? prospect.ownerUserId ?? null,
        operatorUserId: prospect.operatorUserId ?? null,
        warmthLevel: prospect.warmthLevel ?? null,
        band: prospect.band ?? null,
        nextAction: prospect.nextAction ?? null,
        introUserId: prospect.introUserId ?? null,
        fitScore: prospect.fitScore ?? null,
        warmthScore: prospect.warmthScore ?? null,
        timingScore: prospect.timingScore ?? null,
        weightedScore: prospect.weightedScore ?? null,
        outreachState: prospect.outreachState,
        breakdown: prospect.scoreBreakdown ?? null,
        scoredAt: iso(prospect.scoredAt),
        updatedAt: iso(prospect.updatedAt),
      }
    },
    async listConfirmedFacts(customerCompanyId, scope) {
      const facts = await findWithDecryption(
        getEm().fork(),
        ProspectCompanyFact,
        {
          tenantId: scope.tenantId,
          organizationId: scope.organizationId,
          customerCompanyId,
          status: 'confirmed',
          deletedAt: null,
        } as FilterQuery<ProspectCompanyFact>,
        { orderBy: { observedAt: 'desc' } },
        scope,
      )
      return facts.map(toFactSummary)
    },
    async getFacts(factIds, scope) {
      const unique = Array.from(new Set(factIds))
      if (unique.length === 0) return []
      const facts = await findWithDecryption(
        getEm().fork(),
        ProspectCompanyFact,
        { tenantId: scope.tenantId, organizationId: scope.organizationId, id: { $in: unique }, deletedAt: null } as FilterQuery<ProspectCompanyFact>,
        {},
        scope,
      )
      return facts.map(toFactSummary)
    },
    async resolveDeliveryTeam(input) {
      const scope = { tenantId: input.tenantId, organizationId: input.organizationId }
      const where: Record<string, unknown> = { ...scope, deletedAt: null }
      if (input.personId) where.customerPersonId = input.personId
      else if (input.companyId) where.customerCompanyId = input.companyId
      else return { operatorUserId: null, managerUserId: null }
      const [prospect] = await findWithDecryption(
        getEm().fork(),
        Prospect,
        where as FilterQuery<Prospect>,
        { orderBy: { updatedAt: 'desc' }, limit: 1 },
        scope,
      )
      if (!prospect) return { operatorUserId: null, managerUserId: null }
      const managerUserId = await createPlaybookGateway(getContainer(), scope).getManagerUserId(prospect.strategyId)
      return { operatorUserId: prospect.operatorUserId ?? null, managerUserId }
    },
  }
}
