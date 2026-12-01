import type { EntityManager } from '@mikro-orm/postgresql'
import type { z } from 'zod'
import { findOneWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { User } from '@open-mercato/core/modules/auth/data/entities'
import { AgentPrincipal } from '@open-mercato/enterprise/modules/agent_orchestrator/data/entities'
import { findPipelineRun, isActiveStatus } from './projection'
import { decideDraftStart, type DraftTriggerDecision, type DraftTriggerSource } from './triggers'
import { hasActiveDraft, isChampionSeat, type BizdevPeers, type BizdevScope, type Resolver } from './peers'

export type SubscriberContext = Resolver & {
  container?: Resolver
  tenantId?: string | null
  organizationId?: string | null
}

export function resolveSubscriberContainer(ctx: SubscriberContext): Resolver {
  return ctx.container ?? { resolve: ctx.resolve }
}

function readScopeValue(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
}

export function parseScopedPayload<T extends { tenantId: string; organizationId: string }>(
  schema: z.ZodType<T>,
  payload: unknown,
  ctx: Pick<SubscriberContext, 'tenantId' | 'organizationId'>,
): T | null {
  const record = payload && typeof payload === 'object' && !Array.isArray(payload) ? (payload as Record<string, unknown>) : {}
  const trustedTenant = readScopeValue(ctx.tenantId)
  const trustedOrganization = readScopeValue(ctx.organizationId)
  const payloadTenant = readScopeValue(record.tenantId)
  const payloadOrganization = readScopeValue(record.organizationId)
  if (trustedTenant && payloadTenant && trustedTenant !== payloadTenant) return null
  if (trustedOrganization && payloadOrganization && trustedOrganization !== payloadOrganization) return null
  const parsed = schema.safeParse({
    ...record,
    tenantId: trustedTenant ?? payloadTenant,
    organizationId: trustedOrganization ?? payloadOrganization,
  })
  return parsed.success ? parsed.data : null
}

export async function isAgentUser(em: EntityManager, scope: BizdevScope, userId: string | null | undefined): Promise<boolean> {
  if (!userId) return false
  const user = await findOneWithDecryption(em, User, { id: userId, tenantId: scope.tenantId }, {}, scope)
  return user?.kind === 'agent'
}

export async function resolveHumanInitiator(
  em: EntityManager,
  scope: BizdevScope,
  peers: BizdevPeers,
  params: { actorUserId: string | null | undefined; strategyId: string | null | undefined },
): Promise<string | null> {
  if (params.actorUserId && !(await isAgentUser(em, scope, params.actorUserId))) return params.actorUserId
  if (params.actorUserId) {
    const principal = await em.findOne(AgentPrincipal, { userId: params.actorUserId, organizationId: scope.organizationId })
    if (principal && params.strategyId) {
      const scout = await findPipelineRun(em, scope, { kind: 'strategy', id: params.strategyId })
      if (scout?.onBehalfOfUserId) return scout.onBehalfOfUserId
    }
  }
  if (!params.strategyId) return null
  const strategy = await peers.playbooks.getStrategy(scope, params.strategyId)
  return strategy?.managerUserId ?? null
}

export type DraftCandidate = { prospectId: string; decision: DraftTriggerDecision; onBehalfOfUserId: string | null; idempotencyKey: string }

export async function evaluateDraftCandidate(
  em: EntityManager,
  scope: BizdevScope,
  peers: BizdevPeers,
  prospectId: string,
  source: DraftTriggerSource,
  keySuffix: string,
): Promise<DraftCandidate | null> {
  const prospect = await peers.prospects.getProspect(prospectId, scope)
  if (!prospect) return null
  const [champion, activeDraft, run] = await Promise.all([
    isChampionSeat(em, scope, prospect),
    hasActiveDraft(em, scope, prospectId),
    findPipelineRun(em, scope, { kind: 'prospect', id: prospectId }),
  ])
  const decision = decideDraftStart({
    source,
    isChampion: champion,
    outreachState: prospect.outreachState,
    hasActiveDraft: activeDraft,
    draftRunning: !!run && run.lastProcess === 'draft' && isActiveStatus(run.status),
    band: prospect.band ?? null,
    nextAction: prospect.nextAction ?? null,
    lastDraftBand: run?.lastDraftBand ?? null,
    lastDraftNextAction: run?.lastDraftNextAction ?? null,
    lastDraftAttempted: Boolean(run?.lastDraftBand ?? run?.lastDraftNextAction),
  })
  let onBehalfOfUserId = prospect.ownerUserId ?? prospect.operatorUserId ?? null
  if (!onBehalfOfUserId) {
    const strategy = await peers.playbooks.getStrategy(scope, prospect.strategyId)
    onBehalfOfUserId = strategy?.managerUserId ?? null
  }
  return {
    prospectId,
    decision,
    onBehalfOfUserId,
    idempotencyKey: `draft:${source}:${prospectId}:${prospect.band ?? 'none'}:${prospect.nextAction ?? 'none'}:${keySuffix}`.slice(0, 200),
  }
}
