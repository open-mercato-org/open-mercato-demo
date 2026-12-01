import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import { findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { ActionLog } from '@open-mercato/core/modules/audit_logs/data/entities'
import { User } from '@open-mercato/core/modules/auth/data/entities'
import { AgentPrincipal } from '@open-mercato/enterprise/modules/agent_orchestrator/data/entities'
import { ProspectCompanyFact, ProspectCompanyProfile, ProspectSeat } from '../../prospects/data/entities'
import { OutreachDraft, OutreachTouch } from '../../outreach/data/entities'
import { DeliveryLeadLink, DeliveryProject } from '../../delivery_projects/data/entities'
import { PIPELINE_RESOURCE_KIND, agentIdOfPrincipal } from '../data/constants'
import { loadProspects, type BizdevScope } from './peers'

export type HistoryActorKind = 'agent' | 'person' | 'system'

export type HistoryItem = {
  id: string
  createdAt: string
  commandId: string
  actionLabel: string | null
  resourceKind: string | null
  resourceId: string | null
  actorKind: HistoryActorKind
  actorUserId: string | null
  actorName: string | null
  agentId: string | null
  onBehalfOfUserId: string | null
  onBehalfOfName: string | null
  agentRunId: string | null
  executionState: string
}

export type HistoryResources = Record<string, Set<string>>

function scoped(scope: BizdevScope) {
  return { tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null }
}

function add(resources: HistoryResources, kind: string, ids: Iterable<string | null | undefined>): void {
  const bucket = resources[kind] ?? new Set<string>()
  for (const id of ids) if (id) bucket.add(id)
  resources[kind] = bucket
}

export async function collectHistoryResources(
  em: EntityManager,
  scope: BizdevScope,
  subject: { companyId?: string; personId?: string },
): Promise<HistoryResources> {
  const resources: HistoryResources = {}
  const prospects = subject.personId
    ? await loadProspects(em, scope, { customerPersonId: subject.personId })
    : subject.companyId
      ? await loadProspects(em, scope, { customerCompanyId: subject.companyId })
      : []
  const companyIds = subject.companyId ? [subject.companyId] : Array.from(new Set(prospects.map((prospect) => prospect.customerCompanyId)))
  const prospectIds = prospects.map((prospect) => prospect.id)
  add(resources, 'customers.company', companyIds)
  if (subject.personId) add(resources, 'customers.person', [subject.personId])
  add(resources, 'prospects.prospect', prospectIds)
  if (companyIds.length > 0) {
    const byCompany = { ...scoped(scope), customerCompanyId: { $in: companyIds } }
    const [profiles, facts, seats, projects] = await Promise.all([
      findWithDecryption(em, ProspectCompanyProfile, byCompany as FilterQuery<ProspectCompanyProfile>, {}, scope),
      findWithDecryption(em, ProspectCompanyFact, byCompany as FilterQuery<ProspectCompanyFact>, { limit: 500 }, scope),
      findWithDecryption(
        em,
        ProspectSeat,
        (subject.personId ? { ...byCompany, customerPersonId: subject.personId } : byCompany) as FilterQuery<ProspectSeat>,
        {},
        scope,
      ),
      findWithDecryption(em, DeliveryProject, byCompany as FilterQuery<DeliveryProject>, {}, scope),
    ])
    add(resources, 'prospects.company_profile', profiles.map((profile) => profile.id))
    add(resources, 'prospects.fact', facts.map((fact) => fact.id))
    add(resources, 'prospects.seat', seats.map((seat) => seat.id))
    add(resources, 'delivery_projects.project', projects.map((project) => project.id))
    add(resources, 'customers.person', seats.map((seat) => seat.customerPersonId))
  }
  if (prospectIds.length > 0) {
    const byProspect = { ...scoped(scope), prospectId: { $in: prospectIds } }
    const [drafts, touches, leads] = await Promise.all([
      findWithDecryption(em, OutreachDraft, byProspect as FilterQuery<OutreachDraft>, { limit: 500 }, scope),
      findWithDecryption(em, OutreachTouch, byProspect as FilterQuery<OutreachTouch>, { limit: 500 }, scope),
      findWithDecryption(em, DeliveryLeadLink, byProspect as FilterQuery<DeliveryLeadLink>, {}, scope),
    ])
    add(resources, 'outreach.draft', drafts.map((draft) => draft.id))
    add(resources, 'outreach.touch', touches.map((touch) => touch.id))
    add(resources, 'delivery_projects.lead_link', leads.map((lead) => lead.id))
    add(resources, 'customers.deal', leads.map((lead) => lead.dealId))
  }
  add(resources, PIPELINE_RESOURCE_KIND, [...companyIds, ...prospectIds])
  return resources
}

function readAgentRunId(snapshot: unknown): string | null {
  if (!snapshot || typeof snapshot !== 'object') return null
  const value = (snapshot as { agentRunId?: unknown }).agentRunId
  return typeof value === 'string' && value.length > 0 ? value : null
}

export function classifyActor(params: {
  actorUserId: string | null
  actorKind: string | null
  sourceKey: string | null
}): HistoryActorKind {
  if (!params.actorUserId) return 'system'
  if (params.actorKind === 'agent' || params.sourceKey === 'agent') return 'agent'
  return 'person'
}

export async function loadPipelineHistory(
  em: EntityManager,
  scope: BizdevScope,
  subject: { companyId?: string; personId?: string },
  limit: number,
): Promise<HistoryItem[]> {
  const resources = await collectHistoryResources(em, scope, subject)
  const or = Object.entries(resources)
    .filter(([, ids]) => ids.size > 0)
    .map(([kind, ids]) => ({ resourceKind: kind, resourceId: { $in: [...ids].slice(0, 1000) } }))
  if (or.length === 0) return []
  const logs = await findWithDecryption(
    em,
    ActionLog,
    { tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null, $or: or } as FilterQuery<ActionLog>,
    { orderBy: { createdAt: 'desc' }, limit },
    scope,
  )
  const userIds = Array.from(
    new Set(logs.flatMap((log) => [log.actorUserId, log.onBehalfOfUserId]).filter((id): id is string => typeof id === 'string')),
  )
  const users = userIds.length
    ? await findWithDecryption(em, User, { id: { $in: userIds }, tenantId: scope.tenantId } as FilterQuery<User>, {}, scope)
    : []
  const principals = userIds.length
    ? await em.find(AgentPrincipal, { userId: { $in: userIds }, organizationId: scope.organizationId } as FilterQuery<AgentPrincipal>)
    : []
  const userById = new Map(users.map((user) => [user.id, user]))
  const agentByUser = new Map(principals.map((principal) => [principal.userId, agentIdOfPrincipal(principal.agentDefinitionId)]))
  const nameOf = (id: string | null | undefined): string | null => {
    if (!id) return null
    const user = userById.get(id)
    return user ? user.name?.trim() || user.email : null
  }
  return logs
    .map((log) => {
      const actorUserId = log.actorUserId ?? null
      const agentId = actorUserId ? agentByUser.get(actorUserId) ?? null : null
      const actorKind = classifyActor({
        actorUserId,
        actorKind: agentId ? 'agent' : actorUserId ? userById.get(actorUserId)?.kind ?? null : null,
        sourceKey: log.sourceKey ?? null,
      })
      return {
        id: log.id,
        createdAt: new Date(log.createdAt).toISOString(),
        commandId: log.commandId,
        actionLabel: log.actionLabel ?? null,
        resourceKind: log.resourceKind ?? null,
        resourceId: log.resourceId ?? null,
        actorKind,
        actorUserId,
        actorName: nameOf(actorUserId),
        agentId,
        onBehalfOfUserId: log.onBehalfOfUserId ?? null,
        onBehalfOfName: nameOf(log.onBehalfOfUserId),
        agentRunId: actorKind === 'agent' ? readAgentRunId(log.snapshotAfter) : null,
        executionState: log.executionState,
      } satisfies HistoryItem
    })
    .reverse()
}
