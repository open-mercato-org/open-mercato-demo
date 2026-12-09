import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import { findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { User } from '@open-mercato/core/modules/auth/data/entities'
import { BizdevStrategy, BizdevStrategyVersion } from '../../bizdev_playbooks/data/entities'
import { Prospect, ProspectCompanyProfile, ProspectSeat } from '../../prospects/data/entities'
import { loadCrmCompanies, loadCrmPeople } from '../../prospects/lib/crm'
import { OutreachDraft, OutreachTouch } from '../../outreach/data/entities'
import { DeliveryProject } from '../../delivery_projects/data/entities'
import { BizdevPipelineRun } from '../data/entities'
import type { BizdevScope } from './peers'
import type {
  CockpitCompany,
  CockpitData,
  CockpitDraft,
  CockpitProject,
  CockpitProspect,
  CockpitRun,
  CockpitStrategy,
} from './cockpitModel'

const COMPANY_LIMIT = 300
const PROSPECT_LIMIT = 1500
const RUN_LIMIT = 40
const DRAFT_LIMIT = 50
const OUTREACH_DRAFT_STATUSES = ['pending_approval', 'approved', 'sent'] as const
const DRAFT_STATUS_RANK: Record<string, number> = { sent: 3, approved: 2, pending_approval: 1 }

function iso(value: Date | string | null | undefined): string | null {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

function toNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function scoped(scope: BizdevScope) {
  return { tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null }
}

async function loadPublishedStrategies(em: EntityManager, scope: BizdevScope): Promise<CockpitStrategy[]> {
  const strategies = await findWithDecryption(
    em,
    BizdevStrategy,
    { ...scoped(scope), status: 'active' } as FilterQuery<BizdevStrategy>,
    { limit: 100 },
    scope,
  )
  if (strategies.length === 0) return []
  const versions = await findWithDecryption(
    em,
    BizdevStrategyVersion,
    { ...scoped(scope), strategyId: { $in: strategies.map((strategy) => strategy.id) }, status: 'published' } as FilterQuery<BizdevStrategyVersion>,
    { orderBy: { publishedAt: 'desc' } },
    scope,
  )
  const latestByStrategy = new Map<string, BizdevStrategyVersion>()
  for (const version of versions) {
    if (!latestByStrategy.has(version.strategyId)) latestByStrategy.set(version.strategyId, version)
  }
  return strategies
    .flatMap((strategy) => {
      const version = latestByStrategy.get(strategy.id)
      if (!version) return []
      return [
        {
          id: strategy.id,
          name: strategy.name,
          versionId: version.id,
          versionNumber: version.versionNumber,
          publishedAt: iso(version.publishedAt),
          segment: version.segment ?? '',
          industries: version.industries ?? [],
          geographies: version.geographies ?? [],
          seatTitles: [...(version.targetSeats ?? [])].sort((left, right) => left.priority - right.priority).map((seat) => seat.title),
          hotThreshold: version.bandThresholds?.hot ?? 0,
          warmThreshold: version.bandThresholds?.warm ?? 0,
          sizeMin: version.sizeMin ?? null,
          sizeMax: version.sizeMax ?? null,
        },
      ]
    })
    .sort((left, right) => (right.publishedAt ?? '').localeCompare(left.publishedAt ?? ''))
}

async function loadUserNames(em: EntityManager, scope: BizdevScope, ids: string[]): Promise<Map<string, string>> {
  const unique = Array.from(new Set(ids.filter((id) => id.length > 0)))
  if (unique.length === 0) return new Map()
  const users = await findWithDecryption(em, User, { id: { $in: unique }, tenantId: scope.tenantId } as FilterQuery<User>, {}, scope)
  return new Map(users.map((user) => [user.id, user.name?.trim() || user.email]))
}

function latestOutreachDraftStatus(drafts: OutreachDraft[]): Map<string, string> {
  const result = new Map<string, string>()
  for (const draft of drafts) {
    const current = result.get(draft.prospectId)
    if (!current || (DRAFT_STATUS_RANK[draft.status] ?? 0) > (DRAFT_STATUS_RANK[current] ?? 0)) result.set(draft.prospectId, draft.status)
  }
  return result
}

async function loadRuns(
  em: EntityManager,
  scope: BizdevScope,
  filter: { strategyId: string; companyIds: string[]; prospectIds: string[] },
): Promise<BizdevPipelineRun[]> {
  const or: Array<Record<string, unknown>> = [{ subjectKind: 'strategy', subjectId: filter.strategyId }]
  if (filter.companyIds.length) or.push({ customerCompanyId: { $in: filter.companyIds } })
  if (filter.prospectIds.length) or.push({ prospectId: { $in: filter.prospectIds } })
  return em.find(
    BizdevPipelineRun,
    { ...scoped(scope), $or: or } as FilterQuery<BizdevPipelineRun>,
    { orderBy: { updatedAt: 'desc' }, limit: RUN_LIMIT },
  )
}

export async function loadCockpit(
  em: EntityManager,
  scope: BizdevScope,
  viewerUserId: string,
  requestedStrategyId: string | null,
): Promise<CockpitData> {
  const strategies = await loadPublishedStrategies(em, scope)
  const strategy = strategies.find((entry) => entry.id === requestedStrategyId) ?? strategies[0] ?? null
  if (!strategy) return { strategies, strategyId: null, companies: [], prospects: [], drafts: [], runs: [], projects: [] }

  const profiles = await findWithDecryption(
    em,
    ProspectCompanyProfile,
    { ...scoped(scope), strategyId: strategy.id } as FilterQuery<ProspectCompanyProfile>,
    { orderBy: { createdAt: 'desc' }, limit: COMPANY_LIMIT },
    scope,
  )
  const companyIds = profiles.map((profile) => profile.customerCompanyId)
  const [crmCompanies, prospectRows, seats, projectRows] = await Promise.all([
    loadCrmCompanies(em, scope, companyIds),
    companyIds.length
      ? findWithDecryption(
          em,
          Prospect,
          { ...scoped(scope), strategyId: strategy.id, customerCompanyId: { $in: companyIds } } as FilterQuery<Prospect>,
          { limit: PROSPECT_LIMIT },
          scope,
        )
      : Promise.resolve([] as Prospect[]),
    companyIds.length
      ? findWithDecryption(
          em,
          ProspectSeat,
          { ...scoped(scope), strategyId: strategy.id, customerCompanyId: { $in: companyIds } } as FilterQuery<ProspectSeat>,
          {},
          scope,
        )
      : Promise.resolve([] as ProspectSeat[]),
    companyIds.length
      ? findWithDecryption(
          em,
          DeliveryProject,
          { ...scoped(scope), customerCompanyId: { $in: companyIds } } as FilterQuery<DeliveryProject>,
          { limit: COMPANY_LIMIT },
          scope,
        )
      : Promise.resolve([] as DeliveryProject[]),
  ])
  const prospectIds = prospectRows.map((prospect) => prospect.id)
  const [people, outreachDrafts, touches, runRows] = await Promise.all([
    loadCrmPeople(em, scope, prospectRows.map((prospect) => prospect.customerPersonId)),
    prospectIds.length
      ? findWithDecryption(
          em,
          OutreachDraft,
          { ...scoped(scope), prospectId: { $in: prospectIds }, status: { $in: [...OUTREACH_DRAFT_STATUSES] } } as FilterQuery<OutreachDraft>,
          { orderBy: { createdAt: 'desc' } },
          scope,
        )
      : Promise.resolve([] as OutreachDraft[]),
    prospectIds.length
      ? findWithDecryption(
          em,
          OutreachTouch,
          { ...scoped(scope), prospectId: { $in: prospectIds } } as FilterQuery<OutreachTouch>,
          { fields: ['id', 'prospectId'] },
          scope,
        )
      : Promise.resolve([] as OutreachTouch[]),
    loadRuns(em, scope, { strategyId: strategy.id, companyIds, prospectIds }),
  ])

  const draftStatusByProspect = latestOutreachDraftStatus(outreachDrafts)
  const touchCounts = new Map<string, number>()
  for (const touch of touches) touchCounts.set(touch.prospectId, (touchCounts.get(touch.prospectId) ?? 0) + 1)
  const seatByPerson = new Map(seats.map((seat) => [`${seat.customerCompanyId}:${seat.customerPersonId}`, seat]))
  const prospectById = new Map(prospectRows.map((prospect) => [prospect.id, prospect]))

  const companies: CockpitCompany[] = profiles.map((profile) => {
    const crm = crmCompanies.get(profile.customerCompanyId)
    return {
      profileId: profile.id,
      customerCompanyId: profile.customerCompanyId,
      name: crm?.displayName ?? null,
      domain: crm?.domain ?? null,
      researchStatus: profile.researchStatus,
      source: profile.source,
      discoveryReason: profile.discoveryReason ?? null,
      createdAt: iso(profile.createdAt),
      updatedAt: iso(profile.updatedAt),
    }
  })

  const prospects: CockpitProspect[] = prospectRows.map((prospect) => {
    const person = people.get(prospect.customerPersonId)
    const seat = seatByPerson.get(`${prospect.customerCompanyId}:${prospect.customerPersonId}`)
    return {
      id: prospect.id,
      customerCompanyId: prospect.customerCompanyId,
      customerPersonId: prospect.customerPersonId,
      personName: person?.displayName ?? null,
      seatTitle: seat?.seatTitle ?? person?.jobTitle ?? null,
      seatRole: seat?.role ?? null,
      score: toNumber(prospect.weightedScore),
      band: prospect.band ?? null,
      outreachState: prospect.outreachState,
      draftStatus: draftStatusByProspect.get(prospect.id) ?? null,
      touches: touchCounts.get(prospect.id) ?? 0,
      updatedAt: iso(prospect.updatedAt),
    }
  })

  const pendingDrafts = outreachDrafts.filter((draft) => draft.status === 'pending_approval').slice(0, DRAFT_LIMIT)
  const ownerNames = await loadUserNames(
    em,
    scope,
    pendingDrafts.map((draft) => prospectById.get(draft.prospectId)?.ownerUserId ?? '').filter((id) => id.length > 0),
  )
  const drafts: CockpitDraft[] = pendingDrafts.map((draft) => {
    const prospect = prospectById.get(draft.prospectId) ?? null
    const ownerUserId = prospect?.ownerUserId ?? null
    return {
      id: draft.id,
      prospectId: draft.prospectId,
      customerCompanyId: prospect?.customerCompanyId ?? null,
      personName: prospect ? people.get(prospect.customerPersonId)?.displayName ?? null : null,
      companyName: prospect ? crmCompanies.get(prospect.customerCompanyId)?.displayName ?? null : null,
      channel: draft.channel,
      subject: draft.subject ?? null,
      body: draft.body ?? '',
      hookTitle: draft.hookTitle ?? null,
      ownerName: ownerUserId ? ownerNames.get(ownerUserId) ?? null : null,
      viewerMayApprove: !!prospect && (prospect.ownerUserId === viewerUserId || prospect.operatorUserId === viewerUserId),
      createdAt: iso(draft.createdAt),
      updatedAt: iso(draft.updatedAt),
    }
  })

  const runs: CockpitRun[] = runRows.map((run) => {
    const prospect = run.prospectId ? prospectById.get(run.prospectId) : undefined
    const subjectName =
      run.subjectKind === 'strategy'
        ? strategy.name
        : prospect
          ? people.get(prospect.customerPersonId)?.displayName ?? null
          : run.customerCompanyId
            ? crmCompanies.get(run.customerCompanyId)?.displayName ?? null
            : null
    return {
      id: run.id,
      subjectKind: run.subjectKind,
      subjectId: run.subjectId,
      subjectName,
      customerCompanyId: run.customerCompanyId ?? null,
      prospectId: run.prospectId ?? null,
      lastProcess: run.lastProcess,
      lastStep: run.lastStep,
      status: run.status,
      errorMessage: run.errorMessage ?? null,
      agentRunId: run.agentRunId ?? null,
      workflowInstanceId: run.workflowInstanceId ?? null,
      startedAt: iso(run.startedAt),
      finishedAt: iso(run.finishedAt),
      updatedAt: iso(run.updatedAt),
    }
  })

  const projects: CockpitProject[] = projectRows.map((project) => ({
    id: project.id,
    name: project.name,
    customerCompanyId: project.customerCompanyId ?? null,
  }))

  return { strategies, strategyId: strategy.id, companies, prospects, drafts, runs, projects }
}
