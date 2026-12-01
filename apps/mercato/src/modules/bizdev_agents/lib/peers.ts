import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import { findOneWithDecryption, findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import type { BizdevHookMatcher, BizdevPlaybookService } from '../../bizdev_playbooks/lib/playbookService'
import { BIZDEV_HOOK_MATCHER, BIZDEV_PLAYBOOK_SERVICE } from '../../bizdev_playbooks/lib/playbookService'
import type { ProspectService } from '../../prospects/lib/prospectService'
import { PROSPECT_SERVICE_KEY } from '../../prospects/lib/prospectService'
import { Prospect, ProspectCompanyProfile, ProspectSeat } from '../../prospects/data/entities'
import { OutreachDraft } from '../../outreach/data/entities'
import { ACTIVE_DRAFT_STATUSES } from '../../outreach/data/constants'

export type Resolver = { resolve: <T = unknown>(name: string) => T }
export type BizdevScope = { tenantId: string; organizationId: string }

export type BizdevPeers = {
  playbooks: BizdevPlaybookService
  matcher: BizdevHookMatcher
  prospects: ProspectService
}

export function tryResolve<T>(container: Resolver, name: string): T | null {
  try {
    return (container.resolve<T>(name) as T | undefined) ?? null
  } catch {
    return null
  }
}

export function resolvePeers(container: Resolver): BizdevPeers {
  const playbooks = tryResolve<BizdevPlaybookService>(container, BIZDEV_PLAYBOOK_SERVICE)
  const matcher = tryResolve<BizdevHookMatcher>(container, BIZDEV_HOOK_MATCHER)
  const prospects = tryResolve<ProspectService>(container, PROSPECT_SERVICE_KEY)
  if (!playbooks || !matcher || !prospects) {
    throw new CrudHttpError(503, { error: 'bizdev_agents.errors.peersUnavailable' })
  }
  return { playbooks, matcher, prospects }
}

function scoped(scope: BizdevScope) {
  return { tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null }
}

export async function loadCompanyProfiles(
  em: EntityManager,
  scope: BizdevScope,
  filter: { customerCompanyId?: string; strategyId?: string },
): Promise<ProspectCompanyProfile[]> {
  return findWithDecryption(
    em,
    ProspectCompanyProfile,
    { ...scoped(scope), ...filter } as FilterQuery<ProspectCompanyProfile>,
    { orderBy: { createdAt: 'desc' }, limit: 2000 },
    scope,
  )
}

export async function loadSeats(
  em: EntityManager,
  scope: BizdevScope,
  filter: { customerCompanyId?: string; strategyId?: string; customerPersonId?: string },
): Promise<ProspectSeat[]> {
  return findWithDecryption(em, ProspectSeat, { ...scoped(scope), ...filter } as FilterQuery<ProspectSeat>, { orderBy: { rank: 'asc' } }, scope)
}

export async function isChampionSeat(
  em: EntityManager,
  scope: BizdevScope,
  prospect: { customerCompanyId: string; strategyId: string; customerPersonId: string },
): Promise<boolean> {
  const seat = await findOneWithDecryption(
    em,
    ProspectSeat,
    {
      ...scoped(scope),
      customerCompanyId: prospect.customerCompanyId,
      strategyId: prospect.strategyId,
      customerPersonId: prospect.customerPersonId,
    } as FilterQuery<ProspectSeat>,
    {},
    scope,
  )
  return !!seat && seat.rank === 1
}

export async function loadProspectsByIds(em: EntityManager, scope: BizdevScope, ids: string[]): Promise<Prospect[]> {
  if (ids.length === 0) return []
  return findWithDecryption(em, Prospect, { ...scoped(scope), id: { $in: ids } } as FilterQuery<Prospect>, {}, scope)
}

export async function loadProspects(
  em: EntityManager,
  scope: BizdevScope,
  filter: { customerCompanyId?: string; customerPersonId?: string; strategyId?: string },
): Promise<Prospect[]> {
  return findWithDecryption(em, Prospect, { ...scoped(scope), ...filter } as FilterQuery<Prospect>, { limit: 500 }, scope)
}

export async function findChampionProspectIds(
  em: EntityManager,
  scope: BizdevScope,
  filter: { customerCompanyId: string; strategyId?: string | null },
): Promise<string[]> {
  const seats = await loadSeats(em, scope, {
    customerCompanyId: filter.customerCompanyId,
    ...(filter.strategyId ? { strategyId: filter.strategyId } : {}),
  })
  const champions = seats.filter((seat) => seat.rank === 1)
  if (champions.length === 0) return []
  const prospects = await loadProspects(em, scope, { customerCompanyId: filter.customerCompanyId })
  return prospects
    .filter((prospect) => champions.some((seat) => seat.customerPersonId === prospect.customerPersonId && seat.strategyId === prospect.strategyId))
    .map((prospect) => prospect.id)
}

export async function hasActiveDraft(em: EntityManager, scope: BizdevScope, prospectId: string): Promise<boolean> {
  const drafts = await findWithDecryption(
    em,
    OutreachDraft,
    { ...scoped(scope), prospectId, status: { $in: [...ACTIVE_DRAFT_STATUSES] } } as FilterQuery<OutreachDraft>,
    { limit: 1 },
    scope,
  )
  return drafts.length > 0
}
