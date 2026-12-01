import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import { findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { User } from '@open-mercato/core/modules/auth/data/entities'
import { Prospect } from '../../prospects/data/entities'
import { OutreachDraft, OutreachTouch } from '../../outreach/data/entities'
import { DeliveryProject } from '../../delivery_projects/data/entities'
import type { BizdevPeers, BizdevScope } from './peers'

const ROW_LIMIT = 5000
const REPLY_OUTCOMES = new Set(['replied', 'accepted', 'call_booked'])

export type BandCounts = { hot: number; warm: number; nurture: number; unscored: number }

export type OwnerRollupRow = {
  ownerUserId: string | null
  ownerName: string | null
  bands: BandCounts
  draftsPending: number
  draftsApproved: number
  draftsSent: number
  callsBooked: number
}

export type StrategyRollupRow = {
  strategyId: string
  strategyName: string | null
  versionNumber: number | null
  bands: BandCounts
  prospects: number
  projects: number
}

export type HookRollupRow = {
  hookId: string
  hookTitle: string | null
  drafts: number
  approved: number
  replies: number
  callsBooked: number
}

export type RollupData = {
  prospects: Array<{ id: string; ownerUserId: string | null; strategyId: string; band: string | null; customerCompanyId: string }>
  drafts: Array<{ id: string; prospectId: string; hookId: string; hookTitle: string | null; status: string; approvedAt: Date | null }>
  touches: Array<{ prospectId: string; draftId: string | null; outcome: string }>
  projects: Array<{ customerCompanyId: string | null }>
}

function emptyBands(): BandCounts {
  return { hot: 0, warm: 0, nurture: 0, unscored: 0 }
}

function bump(bands: BandCounts, band: string | null): void {
  if (band === 'hot' || band === 'warm' || band === 'nurture') bands[band] += 1
  else bands.unscored += 1
}

export function rollupByOwner(data: RollupData): Array<Omit<OwnerRollupRow, 'ownerName'>> {
  const ownerOfProspect = new Map(data.prospects.map((prospect) => [prospect.id, prospect.ownerUserId]))
  const rows = new Map<string, Omit<OwnerRollupRow, 'ownerName'>>()
  const rowFor = (ownerUserId: string | null) => {
    const key = ownerUserId ?? 'none'
    const existing = rows.get(key)
    if (existing) return existing
    const created = { ownerUserId, bands: emptyBands(), draftsPending: 0, draftsApproved: 0, draftsSent: 0, callsBooked: 0 }
    rows.set(key, created)
    return created
  }
  for (const prospect of data.prospects) bump(rowFor(prospect.ownerUserId).bands, prospect.band)
  for (const draft of data.drafts) {
    if (!ownerOfProspect.has(draft.prospectId)) continue
    const row = rowFor(ownerOfProspect.get(draft.prospectId) ?? null)
    if (draft.status === 'pending_approval') row.draftsPending += 1
    if (draft.status === 'approved') row.draftsApproved += 1
    if (draft.status === 'sent') row.draftsSent += 1
  }
  for (const touch of data.touches) {
    if (touch.outcome !== 'call_booked' || !ownerOfProspect.has(touch.prospectId)) continue
    rowFor(ownerOfProspect.get(touch.prospectId) ?? null).callsBooked += 1
  }
  return [...rows.values()].sort((left, right) => right.bands.hot - left.bands.hot || right.draftsPending - left.draftsPending)
}

export function rollupByStrategy(data: RollupData): Array<Omit<StrategyRollupRow, 'strategyName' | 'versionNumber'>> {
  const companiesWithProject = new Set(data.projects.map((project) => project.customerCompanyId).filter((id): id is string => !!id))
  const rows = new Map<string, Omit<StrategyRollupRow, 'strategyName' | 'versionNumber'>>()
  const projectCompanies = new Map<string, Set<string>>()
  for (const prospect of data.prospects) {
    const row = rows.get(prospect.strategyId) ?? { strategyId: prospect.strategyId, bands: emptyBands(), prospects: 0, projects: 0 }
    bump(row.bands, prospect.band)
    row.prospects += 1
    rows.set(prospect.strategyId, row)
    if (companiesWithProject.has(prospect.customerCompanyId)) {
      const set = projectCompanies.get(prospect.strategyId) ?? new Set<string>()
      set.add(prospect.customerCompanyId)
      projectCompanies.set(prospect.strategyId, set)
    }
  }
  for (const [strategyId, companies] of projectCompanies) {
    const row = rows.get(strategyId)
    if (row) row.projects = companies.size
  }
  return [...rows.values()].sort((left, right) => right.prospects - left.prospects)
}

export function rollupByHook(data: RollupData): HookRollupRow[] {
  const hookOfDraft = new Map(data.drafts.map((draft) => [draft.id, draft.hookId]))
  const rows = new Map<string, HookRollupRow>()
  for (const draft of data.drafts) {
    const row = rows.get(draft.hookId) ?? { hookId: draft.hookId, hookTitle: draft.hookTitle, drafts: 0, approved: 0, replies: 0, callsBooked: 0 }
    row.drafts += 1
    if (draft.approvedAt || draft.status === 'approved' || draft.status === 'sent') row.approved += 1
    rows.set(draft.hookId, row)
  }
  for (const touch of data.touches) {
    const hookId = touch.draftId ? hookOfDraft.get(touch.draftId) : null
    if (!hookId) continue
    const row = rows.get(hookId)
    if (!row) continue
    if (REPLY_OUTCOMES.has(touch.outcome)) row.replies += 1
    if (touch.outcome === 'call_booked') row.callsBooked += 1
  }
  return [...rows.values()].sort((left, right) => right.drafts - left.drafts)
}

export async function loadRollupData(em: EntityManager, scope: BizdevScope): Promise<RollupData> {
  const where = { tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null }
  const [prospects, drafts, touches, projects] = await Promise.all([
    findWithDecryption(em, Prospect, where as FilterQuery<Prospect>, { limit: ROW_LIMIT }, scope),
    findWithDecryption(em, OutreachDraft, where as FilterQuery<OutreachDraft>, { limit: ROW_LIMIT }, scope),
    findWithDecryption(em, OutreachTouch, where as FilterQuery<OutreachTouch>, { limit: ROW_LIMIT }, scope),
    findWithDecryption(em, DeliveryProject, where as FilterQuery<DeliveryProject>, { limit: ROW_LIMIT }, scope),
  ])
  return {
    prospects: prospects.map((prospect) => ({
      id: prospect.id,
      ownerUserId: prospect.ownerUserId ?? null,
      strategyId: prospect.strategyId,
      band: prospect.band ?? null,
      customerCompanyId: prospect.customerCompanyId,
    })),
    drafts: drafts.map((draft) => ({
      id: draft.id,
      prospectId: draft.prospectId,
      hookId: draft.hookId,
      hookTitle: draft.hookTitle ?? null,
      status: draft.status,
      approvedAt: draft.approvedAt ?? null,
    })),
    touches: touches.map((touch) => ({ prospectId: touch.prospectId, draftId: touch.draftId ?? null, outcome: touch.outcome })),
    projects: projects.map((project) => ({ customerCompanyId: project.customerCompanyId ?? null })),
  }
}

export async function buildRollup(
  em: EntityManager,
  scope: BizdevScope,
  peers: BizdevPeers,
  kind: 'owner' | 'strategy' | 'hook',
): Promise<OwnerRollupRow[] | StrategyRollupRow[] | HookRollupRow[]> {
  const data = await loadRollupData(em, scope)
  if (kind === 'hook') return rollupByHook(data)
  if (kind === 'strategy') {
    const rows = rollupByStrategy(data)
    return Promise.all(
      rows.map(async (row) => {
        const [strategy, version] = await Promise.all([
          peers.playbooks.getStrategy(scope, row.strategyId),
          peers.playbooks.getCurrentVersion(scope, row.strategyId),
        ])
        return { ...row, strategyName: strategy?.name ?? null, versionNumber: version?.versionNumber ?? null }
      }),
    )
  }
  const rows = rollupByOwner(data)
  const ownerIds = rows.map((row) => row.ownerUserId).filter((id): id is string => !!id)
  const users = ownerIds.length
    ? await findWithDecryption(em, User, { id: { $in: ownerIds }, tenantId: scope.tenantId } as FilterQuery<User>, {}, scope)
    : []
  const names = new Map(users.map((user) => [user.id, user.name?.trim() || user.email]))
  return rows.map((row) => ({ ...row, ownerName: row.ownerUserId ? names.get(row.ownerUserId) ?? null : null }))
}
