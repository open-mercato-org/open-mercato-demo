import type { EntityManager } from '@mikro-orm/postgresql'
import { createRequestContainer } from '@open-mercato/shared/lib/di/container'
import { findOneWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import type { ObjectPreviewData } from '@open-mercato/shared/modules/messages/types'
import { WarrantyClaim } from '@open-mercato/core/modules/warranty_claims/data/entities'

export async function loadClaimMessagePreview(
  entityId: string,
  ctx: { tenantId: string; organizationId?: string | null },
): Promise<ObjectPreviewData> {
  const { t } = await resolveTranslations()
  const { resolve } = await createRequestContainer()
  const em = resolve('em') as EntityManager
  const where: Record<string, unknown> = { id: entityId, tenantId: ctx.tenantId, deletedAt: null }
  if (ctx.organizationId) where.organizationId = ctx.organizationId
  const claim = await findOneWithDecryption(em, WarrantyClaim, where, undefined, { tenantId: ctx.tenantId, organizationId: ctx.organizationId ?? null })
  if (!claim) {
    return { title: t('selena_demo.messageObjects.claim.title', 'Warranty claim'), subtitle: entityId, status: t('selena_demo.messageObjects.claim.notFound', 'Not found'), statusColor: 'gray' }
  }
  return {
    title: claim.claimNumber,
    subtitle: claim.notes ?? undefined,
    status: t(`warranty_claims.status.${claim.status}`, claim.status),
  }
}
