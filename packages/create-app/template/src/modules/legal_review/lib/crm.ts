import type { EntityManager } from '@mikro-orm/postgresql'
import { findOneWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import type { LegalReviewScope } from './release'

export type ClientCompanyRef = { id: string; displayName: string }

export type MeetingRef = {
  id: string
  title: string | null
  interactionType: string
  scheduledAt: string | null
  clientCompanyId: string | null
}

/**
 * Reads a CRM company by id (FK lookup only — no ORM relation from this module).
 * Returns null when the record is missing, deleted, outside the scope or not a company.
 */
export async function loadClientCompany(
  em: EntityManager,
  scope: LegalReviewScope,
  companyId: string,
): Promise<ClientCompanyRef | null> {
  const { CustomerEntity } = await import('@open-mercato/core/modules/customers/data/entities')
  const company = await findOneWithDecryption(
    em,
    CustomerEntity,
    { id: companyId, kind: 'company', tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null },
    undefined,
    scope,
  )
  return company ? { id: company.id, displayName: company.displayName } : null
}

function readRelationId(value: unknown): string | null {
  if (typeof value === 'string') return value
  if (value && typeof value === 'object' && typeof (value as { id?: unknown }).id === 'string') {
    return (value as { id: string }).id
  }
  return null
}

/** Reads a CRM interaction (calendar meeting) by id within the scope. */
export async function loadMeeting(
  em: EntityManager,
  scope: LegalReviewScope,
  interactionId: string,
): Promise<MeetingRef | null> {
  const { CustomerInteraction } = await import('@open-mercato/core/modules/customers/data/entities')
  const interaction = await findOneWithDecryption(
    em,
    CustomerInteraction,
    { id: interactionId, tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null },
    undefined,
    scope,
  )
  if (!interaction) return null
  return {
    id: interaction.id,
    title: interaction.title ?? null,
    interactionType: interaction.interactionType,
    scheduledAt: interaction.scheduledAt ? interaction.scheduledAt.toISOString() : null,
    clientCompanyId: readRelationId(interaction.entity),
  }
}
