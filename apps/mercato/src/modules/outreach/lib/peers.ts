import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import {
  BIZDEV_HOOK_MATCHER_KEY,
  BIZDEV_PLAYBOOK_SERVICE_KEY,
  PROSPECT_SERVICE_KEY,
  type DraftChannel,
  type NextAction,
  type OutreachState,
} from '../data/constants'
import type { MatchLeafTrace } from '../data/entities'
import type { PublishedFigureLike } from './labelledNumbers'
import { tryResolve, type OutreachScope, type Resolver } from './runtime'

export type PeerHook = {
  id: string
  title: string
  strategyId: string | null
  status: string
  channels: string[]
  publishedFigures: PublishedFigureLike[]
  publishedCaseUrl: string | null
}

export type PeerHookRejection = {
  hookId: string
  title: string
  failedOn: 'use_when' | 'dont_use_when' | 'channel'
  trace: MatchLeafTrace[]
}

export type PeerHookMatch = {
  hook: { id: string; title: string } | null
  reason: { useWhen: MatchLeafTrace[]; dontUseWhen: MatchLeafTrace[] }
  rejected: PeerHookRejection[]
  closestRejection: PeerHookRejection | null
}

export type PeerProspect = {
  id: string
  strategyId: string
  customerPersonId: string
  customerCompanyId: string
  personName: string | null
  companyName: string | null
  ownerUserId: string | null
  operatorUserId: string | null
  nextAction: NextAction | null
  band: string | null
  outreachState: OutreachState
  updatedAt: string | null
}

export type PeerFact = {
  id: string
  customerCompanyId: string
  key: string
  value: string
  sourceUrl: string
  observedAt: string
  confidence: number | null
  status: string
}

export type PeerMatchContext = {
  strategyId: string | null
  context: Record<string, unknown>
  factIds: Record<string, string>
}

type BizdevPlaybookServiceLike = {
  getHook(scope: OutreachScope, hookId: string): Promise<PeerHook | null>
}

type BizdevHookMatcherLike = {
  match(input: { scope: OutreachScope; strategyId: string | null; context: Record<string, unknown>; now?: Date }): Promise<PeerHookMatch>
}

type ProspectServiceLike = {
  getProspect(prospectId: string, scope: OutreachScope): Promise<PeerProspect | null>
  getMatchContext(prospectId: string, scope: OutreachScope): Promise<PeerMatchContext | null>
  getFacts(factIds: string[], scope: OutreachScope): Promise<PeerFact[]>
  listConfirmedFacts(customerCompanyId: string, scope: OutreachScope): Promise<PeerFact[]>
}

export type OutreachPeers = {
  playbooks: BizdevPlaybookServiceLike
  matcher: BizdevHookMatcherLike
  prospects: ProspectServiceLike
}

function hasMethods(value: unknown, methods: string[]): boolean {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  return methods.every((method) => typeof record[method] === 'function')
}

export function resolveProspectService(container: Resolver): ProspectServiceLike | null {
  const service = tryResolve<unknown>(container, PROSPECT_SERVICE_KEY)
  return hasMethods(service, ['getProspect', 'getMatchContext', 'getFacts', 'listConfirmedFacts']) ? (service as ProspectServiceLike) : null
}

export function resolveOutreachPeers(container: Resolver): OutreachPeers {
  const playbooks = tryResolve<unknown>(container, BIZDEV_PLAYBOOK_SERVICE_KEY)
  const matcher = tryResolve<unknown>(container, BIZDEV_HOOK_MATCHER_KEY)
  const prospects = resolveProspectService(container)
  if (!hasMethods(playbooks, ['getHook']) || !hasMethods(matcher, ['match']) || !prospects) {
    throw new CrudHttpError(503, { error: 'outreach.errors.peersUnavailable', code: 'peers_unavailable' })
  }
  return {
    playbooks: playbooks as BizdevPlaybookServiceLike,
    matcher: matcher as BizdevHookMatcherLike,
    prospects,
  }
}

export async function requirePeerProspect(peers: Pick<OutreachPeers, 'prospects'>, scope: OutreachScope, prospectId: string): Promise<PeerProspect> {
  const prospect = await peers.prospects.getProspect(prospectId, scope)
  if (!prospect) throw new CrudHttpError(404, { error: 'outreach.errors.prospectNotFound', code: 'prospect_not_found' })
  return prospect
}

export async function runHookMatch(
  peers: OutreachPeers,
  scope: OutreachScope,
  prospectId: string,
  channel: DraftChannel,
  now?: Date,
): Promise<PeerHookMatch | null> {
  const matchContext = await peers.prospects.getMatchContext(prospectId, scope)
  if (!matchContext) return null
  return peers.matcher.match({
    scope,
    strategyId: matchContext.strategyId ?? null,
    context: { ...matchContext.context, channel },
    ...(now ? { now } : {}),
  })
}
