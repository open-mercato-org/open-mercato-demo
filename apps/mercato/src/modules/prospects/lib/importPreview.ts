import type { EntityManager } from '@mikro-orm/postgresql'
import { runWithCacheTenant, type CacheStrategy } from '@open-mercato/cache'
import { IMPORT_PREVIEW_TTL_MS } from '../data/constants'
import { buildCompanyMatchIndex, matchCompany, type CrmScope } from './crm'
import type { CompanyCsvRow } from './csv'

export type StoredImportPreview = {
  previewId: string
  strategyId: string
  userId: string
  rows: CompanyCsvRow[]
  createdAt: string
}

type Resolver = { resolve: <T = unknown>(name: string) => T }

function previewKey(scope: CrmScope, userId: string, previewId: string): string {
  return `prospects:import-preview:${scope.tenantId}:${scope.organizationId}:${userId}:${previewId}`
}

function resolveCache(container: Resolver): CacheStrategy | null {
  try {
    return container.resolve<CacheStrategy>('cache')
  } catch {
    return null
  }
}

export async function markExistingCompanies(em: EntityManager, scope: CrmScope, rows: CompanyCsvRow[]): Promise<CompanyCsvRow[]> {
  if (!rows.some((row) => row.status === 'new')) return rows
  const index = await buildCompanyMatchIndex(em, scope)
  return rows.map((row) => {
    if (row.status !== 'new' || !row.record) return row
    const match = matchCompany(index, { name: row.record.name, domain: row.record.domain, websiteUrl: row.record.websiteUrl })
    if (!match) return row
    return { ...row, status: 'existing', match: { customerCompanyId: match.id, displayName: match.displayName, matchedBy: match.matchedBy } }
  })
}

export async function storeImportPreview(container: Resolver, scope: CrmScope, preview: StoredImportPreview): Promise<boolean> {
  const cache = resolveCache(container)
  if (!cache) return false
  await runWithCacheTenant(scope.tenantId, () =>
    cache.set(previewKey(scope, preview.userId, preview.previewId), preview, {
      ttl: IMPORT_PREVIEW_TTL_MS,
      tags: [`prospects:import-preview:${scope.tenantId}`],
    }),
  )
  return true
}

export async function takeImportPreview(
  container: Resolver,
  scope: CrmScope,
  userId: string,
  previewId: string,
): Promise<StoredImportPreview | null> {
  const cache = resolveCache(container)
  if (!cache) return null
  const key = previewKey(scope, userId, previewId)
  return runWithCacheTenant(scope.tenantId, async () => {
    const value = (await cache.get(key)) as StoredImportPreview | null
    if (!value || value.previewId !== previewId || value.userId !== userId) return null
    await cache.delete(key)
    return value
  })
}
