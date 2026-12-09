import type { EntityManager } from '@mikro-orm/postgresql'
import { queryRows } from './db'
import { SELENA_CLAIM_FIXTURES, buildEmailPreview } from './fixtures'
import { SELENA_CUSTOMERS } from '../seed/customers'
import type { SelenaInboxItem, SelenaInboxStatus } from '../data/validators'

const CLOSED_CLAIM_STATUSES = new Set(['approved', 'resolved', 'rejected', 'closed', 'cancelled'])

export function deriveInboxStatus(claimStatus: string | null, waitingForMe: boolean): SelenaInboxStatus {
  if (!claimStatus) return 'not_sent'
  if (CLOSED_CLAIM_STATUSES.has(claimStatus)) return 'closed'
  if (waitingForMe) return 'waiting_for_me'
  return 'in_progress'
}

type ClaimRow = { id: string; claim_number: string | null; status: string | null; external_ref: string }

export async function listSelenaInbox(
  em: EntityManager,
  tenantId: string,
  waitingClaimIds: ReadonlySet<string> = new Set(),
): Promise<SelenaInboxItem[]> {
  const refs = SELENA_CLAIM_FIXTURES.map((fixture) => fixture.id)
  const placeholders = refs.map(() => '?').join(', ')
  const rows = await queryRows<ClaimRow>(
    em,
    `select id, claim_number, status, external_ref
       from warranty_claims
      where tenant_id = ? and external_ref in (${placeholders}) and deleted_at is null
      order by created_at asc`,
    [tenantId, ...refs],
  )
  const byRef = new Map<string, ClaimRow>()
  for (const row of rows) {
    if (!byRef.has(row.external_ref)) byRef.set(row.external_ref, row)
  }
  return SELENA_CLAIM_FIXTURES.map((fixture) => {
    const claim = byRef.get(fixture.id) ?? null
    const customer = SELENA_CUSTOMERS.find((entry) => entry.key === fixture.customerKey)
    const claimId = claim ? String(claim.id) : null
    return {
      fixtureId: fixture.id,
      act: fixture.act,
      country: fixture.country,
      language: fixture.language,
      customerName: customer?.displayName ?? fixture.from.name,
      fromName: fixture.from.name,
      fromEmail: fixture.from.email,
      subject: fixture.subject,
      preview: buildEmailPreview(fixture.body),
      receivedAt: fixture.receivedAt,
      status: deriveInboxStatus(claim?.status ?? null, claimId ? waitingClaimIds.has(claimId) : false),
      claimId,
      claimNumber: claim?.claim_number ?? null,
      claimStatus: claim?.status ?? null,
    }
  })
}

export async function findClaimIdsWaitingForUser(
  em: EntityManager,
  tenantId: string,
  userId: string,
  roleNames: readonly string[],
): Promise<Set<string>> {
  const rows = await queryRows<{ claim_id: string | null }>(
    em,
    `select wi.context ->> 'claimId' as claim_id
       from user_tasks t
       join workflow_instances wi on wi.id = t.workflow_instance_id and wi.tenant_id = t.tenant_id
      where t.tenant_id = ?
        and t.status in ('PENDING', 'IN_PROGRESS', 'ESCALATED')
        and (t.assigned_to = ? or t.claimed_by = ? or t.assigned_to_roles && ?::text[])`,
    [tenantId, userId, userId, `{${roleNames.map((role) => `"${role.replace(/["\\]/g, '')}"`).join(',')}}`],
  )
  const result = new Set<string>()
  for (const row of rows) {
    if (row.claim_id) result.add(row.claim_id)
  }
  return result
}
