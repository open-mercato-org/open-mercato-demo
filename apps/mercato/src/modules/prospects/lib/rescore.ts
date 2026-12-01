import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import type { AwilixContainer } from 'awilix'
import { withAtomicFlush } from '@open-mercato/shared/lib/commands/flush'
import { findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { Prospect } from '../data/entities'
import { RESCORE_BATCH_SIZE } from '../data/constants'
import { emitProspectsEvent } from '../events'
import { createPlaybookGateway, type StrategyVersionSnapshot } from './playbooks'
import { loadScoringData } from './scoringData'
import { scoreProspect, type ProspectScorer } from './scorer'

export const PROSPECT_SCORER_KEY = 'prospectScorer'

type Scope = { tenantId: string; organizationId: string }

export type RescoreTarget = {
  prospectIds?: string[]
  customerCompanyId?: string
  customerPersonId?: string
  strategyId?: string
  strategyVersionId?: string
}

export type RescoreSummary = {
  scored: number
  skipped: number
  prospectIds: string[]
}

function resolveScorer(container: AwilixContainer): ProspectScorer {
  try {
    const scorer = container.resolve<ProspectScorer | undefined>(PROSPECT_SCORER_KEY)
    if (scorer && typeof scorer.score === 'function') return scorer
  } catch {
    return { score: scoreProspect }
  }
  return { score: scoreProspect }
}

export async function findProspectsForTarget(em: EntityManager, scope: Scope, target: RescoreTarget): Promise<Prospect[]> {
  const where: Record<string, unknown> = {
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    deletedAt: null,
  }
  if (target.prospectIds?.length) where.id = { $in: target.prospectIds.slice(0, RESCORE_BATCH_SIZE) }
  if (target.customerCompanyId) where.customerCompanyId = target.customerCompanyId
  if (target.customerPersonId) where.customerPersonId = target.customerPersonId
  if (target.strategyId) where.strategyId = target.strategyId
  return findWithDecryption(em, Prospect, where as FilterQuery<Prospect>, { limit: RESCORE_BATCH_SIZE * 10, orderBy: { id: 'asc' } }, scope)
}

export async function rescoreProspects(params: {
  container: AwilixContainer
  em: EntityManager
  scope: Scope
  prospects: Prospect[]
  strategyVersionId?: string | null
  now?: Date
}): Promise<RescoreSummary> {
  const { container, em, scope, prospects } = params
  const now = params.now ?? new Date()
  if (prospects.length === 0) return { scored: 0, skipped: 0, prospectIds: [] }
  const gateway = createPlaybookGateway(container, scope)
  const scorer = resolveScorer(container)
  const versions = new Map<string, StrategyVersionSnapshot | null>()
  for (const strategyId of new Set(prospects.map((prospect) => prospect.strategyId))) {
    let version: StrategyVersionSnapshot | null = null
    if (params.strategyVersionId) {
      const requested = await gateway.getVersion(params.strategyVersionId)
      if (requested && requested.strategyId === strategyId) version = requested
    }
    versions.set(strategyId, version ?? (await gateway.getCurrentVersion(strategyId)))
  }
  const data = await loadScoringData(em, scope, prospects)
  const updates: Array<{
    prospect: Prospect
    previousBand: string | null
    previousNextAction: string | null
    previousOwner: string | null
  }> = []
  let skipped = 0
  await withAtomicFlush(
    em,
    [
      () => {
        for (const entry of data) {
          const version = versions.get(entry.prospect.strategyId) ?? null
          if (!version) {
            skipped += 1
            continue
          }
          const prospect = entry.prospect
          const ownerUserId = entry.person?.ownerUserId ?? prospect.ownerUserId ?? null
          const result = scorer.score({
            version,
            company: entry.resolvedCompany,
            seatTitle: entry.seatTitle ?? entry.person?.jobTitle ?? null,
            ladder: prospect.warmthLevel ?? null,
            ownerUserId,
            connections: entry.connections,
            triggerFacts: entry.triggerFacts,
            outreachState: prospect.outreachState ?? null,
            now,
          })
          updates.push({
            prospect,
            previousBand: prospect.band ?? null,
            previousNextAction: prospect.nextAction ?? null,
            previousOwner: prospect.ownerUserId ?? null,
          })
          prospect.ownerUserId = ownerUserId
          prospect.strategyVersionId = version.id
          prospect.fitScore = result.fit
          prospect.warmthScore = result.warmth
          prospect.timingScore = result.timing
          prospect.weightedScore = result.weighted
          prospect.band = result.band
          prospect.nextAction = result.nextAction
          prospect.introUserId = result.introUserId
          prospect.scoreBreakdown = result.breakdown
          prospect.scoredAt = now
        }
      },
    ],
    { transaction: true, label: 'prospects.prospect.rescore' },
  )
  for (const update of updates) {
    const prospect = update.prospect
    if (update.previousOwner !== (prospect.ownerUserId ?? null)) {
      await emitProspectsEvent(
        'prospects.prospect.owner_changed',
        {
          id: prospect.id,
          prospectId: prospect.id,
          personId: prospect.customerPersonId,
          previousOwnerUserId: update.previousOwner,
          ownerUserId: prospect.ownerUserId ?? null,
          mode: 'crm_sync',
          tenantId: prospect.tenantId,
          organizationId: prospect.organizationId,
        },
        { persistent: true, tenantId: prospect.tenantId, organizationId: prospect.organizationId },
      )
    }
    await emitProspectsEvent(
      'prospects.prospect.scored',
      {
        id: prospect.id,
        prospectId: prospect.id,
        personId: prospect.customerPersonId,
        companyId: prospect.customerCompanyId,
        strategyId: prospect.strategyId,
        strategyVersionId: prospect.strategyVersionId ?? null,
        band: prospect.band ?? null,
        nextAction: prospect.nextAction ?? null,
        weightedScore: prospect.weightedScore ?? null,
        previousBand: update.previousBand,
        previousNextAction: update.previousNextAction,
        changed: update.previousBand !== (prospect.band ?? null) || update.previousNextAction !== (prospect.nextAction ?? null),
        ownerUserId: prospect.ownerUserId ?? null,
        operatorUserId: prospect.operatorUserId ?? null,
        tenantId: prospect.tenantId,
        organizationId: prospect.organizationId,
      },
      { persistent: true, tenantId: prospect.tenantId, organizationId: prospect.organizationId },
    )
  }
  return { scored: updates.length, skipped, prospectIds: updates.map((update) => update.prospect.id) }
}
