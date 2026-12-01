import type { AwilixContainer } from 'awilix'
import type { FilterQuery, EntityManager } from '@mikro-orm/postgresql'
import { createModuleQueue, type Queue } from '@open-mercato/queue'
import type { CommandBus } from '@open-mercato/shared/lib/commands'
import { findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import type { ProgressService, ProgressServiceContext } from '@open-mercato/core/modules/progress/lib/progressService'
import { Prospect } from '../data/entities'
import {
  COMPANY_IMPORT_JOB_TYPE,
  PROSPECTS_COMPANY_IMPORT_QUEUE,
  PROSPECTS_RESCORE_QUEUE,
  RESCORE_BATCH_SIZE,
  RESCORE_JOB_TYPE,
} from '../data/constants'
import { buildSystemCommandContext, buildUserCommandContext } from '../commands/shared'
import { emitProspectsEvent } from '../events'
import type { CompanyCsvRecord } from './csv'

type JobScope = { tenantId: string; organizationId: string; userId?: string | null }

export type RescoreStrategyJobPayload = {
  progressJobId: string | null
  strategyId: string
  strategyVersionId: string | null
  scope: JobScope
}

export type CompanyImportJobPayload = {
  progressJobId: string
  strategyId: string
  rows: Array<{ line: number; record: CompanyCsvRecord }>
  scope: JobScope & { userId: string }
}

const queues = new Map<string, Queue<Record<string, unknown>>>()

export function getProspectsQueue(name: string): Queue<Record<string, unknown>> {
  const existing = queues.get(name)
  if (existing) return existing
  const created = createModuleQueue<Record<string, unknown>>(name, { concurrency: 1 })
  queues.set(name, created)
  return created
}

function progressContext(scope: JobScope): ProgressServiceContext {
  return { tenantId: scope.tenantId, organizationId: scope.organizationId, userId: scope.userId ?? null }
}

function tryResolveProgress(container: AwilixContainer): ProgressService | null {
  try {
    return container.resolve('progressService') as ProgressService
  } catch {
    return null
  }
}

export async function startStrategyRescore(
  container: AwilixContainer,
  params: { strategyId: string; strategyVersionId: string | null; scope: JobScope; totalCount: number },
): Promise<string | null> {
  const progressService = tryResolveProgress(container)
  let progressJobId: string | null = null
  if (progressService) {
    const job = await progressService.createJob(
      {
        jobType: RESCORE_JOB_TYPE,
        name: 'Re-score prospects',
        description: `Re-scoring prospects of strategy ${params.strategyId}`,
        ...(params.totalCount > 0 ? { totalCount: params.totalCount } : {}),
        cancellable: false,
        meta: { strategyId: params.strategyId, strategyVersionId: params.strategyVersionId },
      },
      progressContext(params.scope),
    )
    progressJobId = job.id
  }
  const payload: RescoreStrategyJobPayload = {
    progressJobId,
    strategyId: params.strategyId,
    strategyVersionId: params.strategyVersionId,
    scope: params.scope,
  }
  await getProspectsQueue(PROSPECTS_RESCORE_QUEUE).enqueue(payload)
  return progressJobId
}

export async function listStrategyProspectIds(em: EntityManager, scope: JobScope, strategyId: string): Promise<string[]> {
  const prospects = await findWithDecryption(
    em,
    Prospect,
    { tenantId: scope.tenantId, organizationId: scope.organizationId, strategyId, deletedAt: null } as FilterQuery<Prospect>,
    { orderBy: { id: 'asc' } },
    { tenantId: scope.tenantId, organizationId: scope.organizationId },
  )
  return prospects.map((prospect) => prospect.id)
}

export async function runStrategyRescore(container: AwilixContainer, payload: RescoreStrategyJobPayload): Promise<number> {
  const scope = { tenantId: payload.scope.tenantId, organizationId: payload.scope.organizationId }
  const progressService = payload.progressJobId ? tryResolveProgress(container) : null
  const ctx = progressContext(payload.scope)
  const em = (container.resolve('em') as EntityManager).fork()
  const ids = await listStrategyProspectIds(em, payload.scope, payload.strategyId)
  if (progressService && payload.progressJobId) {
    await progressService.startJob(payload.progressJobId, ctx)
    if (ids.length > 0) await progressService.updateProgress(payload.progressJobId, { totalCount: ids.length, processedCount: 0 }, ctx)
  }
  const commandBus = container.resolve('commandBus') as CommandBus
  const commandCtx = buildSystemCommandContext(container, scope)
  let processed = 0
  for (let offset = 0; offset < ids.length; offset += RESCORE_BATCH_SIZE) {
    const batch = ids.slice(offset, offset + RESCORE_BATCH_SIZE)
    await commandBus.execute('prospects.prospect.rescore', {
      input: {
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
        prospectIds: batch,
        strategyId: payload.strategyId,
        ...(payload.strategyVersionId ? { strategyVersionId: payload.strategyVersionId } : {}),
      },
      ctx: commandCtx,
    })
    processed += batch.length
    if (progressService && payload.progressJobId) {
      await progressService.updateProgress(payload.progressJobId, { totalCount: ids.length, processedCount: processed }, ctx)
    }
  }
  if (progressService && payload.progressJobId) {
    await progressService.completeJob(payload.progressJobId, { resultSummary: { rescored: processed } }, ctx)
  }
  return processed
}

export async function startCompanyImport(
  container: AwilixContainer,
  params: { strategyId: string; rows: CompanyImportJobPayload['rows']; scope: JobScope & { userId: string } },
): Promise<string> {
  const progressService = container.resolve('progressService') as ProgressService
  const job = await progressService.createJob(
    {
      jobType: COMPANY_IMPORT_JOB_TYPE,
      name: 'Import companies',
      description: `${params.rows.length} companies queued for import`,
      totalCount: Math.max(1, params.rows.length),
      cancellable: false,
      meta: { strategyId: params.strategyId },
    },
    progressContext(params.scope),
  )
  const payload: CompanyImportJobPayload = {
    progressJobId: job.id,
    strategyId: params.strategyId,
    rows: params.rows,
    scope: params.scope,
  }
  await getProspectsQueue(PROSPECTS_COMPANY_IMPORT_QUEUE).enqueue(payload)
  return job.id
}

export type CompanyImportSummary = {
  imported: number
  existing: number
  failed: number
  failures: Array<{ line: number; error: string }>
}

export async function runCompanyImport(container: AwilixContainer, payload: CompanyImportJobPayload): Promise<CompanyImportSummary> {
  const progressService = container.resolve('progressService') as ProgressService
  const ctx = progressContext(payload.scope)
  await progressService.startJob(payload.progressJobId, ctx)
  const commandBus = container.resolve('commandBus') as CommandBus
  const commandCtx = buildUserCommandContext(container, payload.scope)
  const summary: CompanyImportSummary = { imported: 0, existing: 0, failed: 0, failures: [] }
  let processed = 0
  for (const row of payload.rows) {
    try {
      const { result } = await commandBus.execute<Record<string, unknown>, { created: boolean }>('prospects.company.add', {
        input: {
          tenantId: payload.scope.tenantId,
          organizationId: payload.scope.organizationId,
          strategyId: payload.strategyId,
          source: 'import',
          notes: row.record.notes,
          company: {
            name: row.record.name,
            domain: row.record.domain,
            websiteUrl: row.record.websiteUrl,
            industry: row.record.industry,
            country: row.record.country,
            headcount: row.record.headcount,
          },
        },
        ctx: commandCtx,
      })
      if (result.created) summary.imported += 1
      else summary.existing += 1
    } catch (error) {
      summary.failed += 1
      if (summary.failures.length < 50) {
        summary.failures.push({ line: row.line, error: error instanceof Error ? error.message : 'prospects.import.errors.rowFailed' })
      }
    }
    processed += 1
    await progressService.updateProgress(payload.progressJobId, { totalCount: Math.max(1, payload.rows.length), processedCount: processed }, ctx)
  }
  await progressService.completeJob(payload.progressJobId, { resultSummary: summary }, ctx)
  await emitProspectsEvent(
    'prospects.import.completed',
    {
      id: payload.progressJobId,
      progressJobId: payload.progressJobId,
      strategyId: payload.strategyId,
      ...summary,
      failures: summary.failures.length,
      tenantId: payload.scope.tenantId,
      organizationId: payload.scope.organizationId,
    },
    { persistent: false, tenantId: payload.scope.tenantId, organizationId: payload.scope.organizationId },
  )
  return summary
}
