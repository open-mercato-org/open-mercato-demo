import type { EntityManager } from '@mikro-orm/postgresql'
import {
  lotQualityActionsSchema,
  lotQualityEvidenceSchema,
  type ClaimEvidenceSource,
  type SelenaLotAlertRecord,
  type SelenaLotAlertView,
} from '../data/validators'
import { CLAIM_LINK_PREFIX, getSelenaLot, loadSelenaClaim } from './claimData'
import { SELENA_LOT_ALERT_WORKFLOW_ID } from './constants'
import { queryFirst, queryRows, readStringColumn } from './db'
import { loadClusterClaims } from './lotAlerts'
import { parseMilestonesReached } from './claimInsight'
import { SELENA_LOT_ALERT_MILESTONES } from './lotAlertWorkflow'

const AGENT_TRACE_HREF_PREFIX = '/backend/traces/'

export type LotAlertClaimFact = {
  claimId: string
  claimNumber: string | null
  status: string
  country: string | null
  customerName: string | null
  organizationId: string
  createdAt: string | null
  email: string | null
  lines: Array<{ sku: string | null; lotNumber: string | null; qtyClaimed: number | null }>
}

export type LotAlertToolView = {
  found: true
  alertId: string
  lotNumber: string
  status: string
  countries: Array<{ country: string; claims: number }>
  claims: LotAlertClaimFact[]
  sources: ClaimEvidenceSource[]
}

export function countCountries(claims: ReadonlyArray<{ country: string | null }>): Array<{ country: string; claims: number }> {
  const counts = new Map<string, number>()
  for (const claim of claims) {
    if (!claim.country) continue
    counts.set(claim.country, (counts.get(claim.country) ?? 0) + 1)
  }
  return Array.from(counts.entries())
    .map(([country, claims]) => ({ country, claims }))
    .sort((left, right) => right.claims - left.claims || left.country.localeCompare(right.country))
}

async function readClaimOrganizations(em: EntityManager, tenantId: string, claimIds: readonly string[]): Promise<Map<string, string>> {
  if (claimIds.length === 0) return new Map()
  const rows = await queryRows<Record<string, unknown>>(
    em,
    `select id, organization_id from warranty_claims where tenant_id = ? and id in (${claimIds.map(() => '?').join(', ')})`,
    [tenantId, ...claimIds],
  )
  return new Map(rows.map((row) => [String(row.id), String(row.organization_id)]))
}

export async function loadLotAlertClaimFacts(
  em: EntityManager,
  tenantId: string,
  record: SelenaLotAlertRecord,
): Promise<LotAlertClaimFact[]> {
  const clusterClaims = await loadClusterClaims(em, tenantId, record.lotNumber)
  const countryByClaim = new Map(clusterClaims.map((claim) => [claim.claimId, claim.country]))
  const organizations = await readClaimOrganizations(em, tenantId, record.claimIds)
  const facts: LotAlertClaimFact[] = []
  for (const claimId of record.claimIds) {
    const organizationId = organizations.get(claimId)
    if (!organizationId) continue
    const claim = await loadSelenaClaim(em, { tenantId, organizationId }, claimId)
    if (!claim.found) continue
    facts.push({
      claimId,
      claimNumber: claim.claimNumber,
      status: claim.status,
      country: countryByClaim.get(claimId) ?? null,
      customerName: claim.customerName,
      organizationId,
      createdAt: claim.receivedAt,
      email: claim.email,
      lines: claim.lines.map((line) => ({ sku: line.sku, lotNumber: line.lotNumber, qtyClaimed: line.qtyClaimed })),
    })
  }
  return facts
}

export async function buildLotAlertToolView(em: EntityManager, tenantId: string, record: SelenaLotAlertRecord): Promise<LotAlertToolView> {
  const claims = await loadLotAlertClaimFacts(em, tenantId, record)
  return {
    found: true,
    alertId: record.alertId,
    lotNumber: record.lotNumber,
    status: record.status,
    countries: countCountries(claims),
    claims,
    sources: claims.map((claim) => ({ type: 'claim', ref: `${CLAIM_LINK_PREFIX}${claim.claimId}` })),
  }
}

function readObject(value: unknown): Record<string, unknown> | null {
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value)
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null
    } catch {
      return null
    }
  }
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null
}

export async function loadLotAlertView(em: EntityManager, tenantId: string, record: SelenaLotAlertRecord): Promise<SelenaLotAlertView> {
  const claims = await loadLotAlertClaimFacts(em, tenantId, record)
  const lot = await getSelenaLot(em, tenantId, record.lotNumber)
  const lotStatuses = await queryRows<Record<string, unknown>>(
    em,
    `select o.name, l.status from wms_inventory_lots l left join organizations o on o.id = l.organization_id
      where l.tenant_id = ? and upper(trim(l.lot_number)) = ? and l.deleted_at is null order by o.name asc`,
    [tenantId, record.lotNumber],
  )
  const workflowRow = record.workflowInstanceId
    ? await queryFirst<Record<string, unknown>>(
        em,
        'select id, status, current_step_id, context from workflow_instances where tenant_id = ? and id = ? and workflow_id = ?',
        [tenantId, record.workflowInstanceId, SELENA_LOT_ALERT_WORKFLOW_ID],
      )
    : null
  const context = readObject(workflowRow?.context)
  const processRow = record.workflowInstanceId
    ? await queryFirst<Record<string, unknown>>(
        em,
        'select milestones_reached from process_instances where tenant_id = ? and workflow_instance_id = ? and deleted_at is null limit 1',
        [tenantId, record.workflowInstanceId],
      )
    : null
  const reached = new Map(parseMilestonesReached(processRow?.milestones_reached).map((entry) => [entry.key, entry.reachedAt]))
  const taskRow = record.workflowInstanceId
    ? await queryFirst<Record<string, unknown>>(
        em,
        `select t.id, t.organization_id, o.name as organization_name
           from user_tasks t
           left join organizations o on o.id = t.organization_id
          where t.tenant_id = ? and t.workflow_instance_id = ? and t.status in ('PENDING', 'IN_PROGRESS')
          order by t.created_at desc limit 1`,
        [tenantId, record.workflowInstanceId],
      )
    : null
  const agentRunRows = record.workflowInstanceId
    ? await queryRows<Record<string, unknown>>(
        em,
        `select id, agent_id, status, completed_at, latency_ms from agent_runs
          where tenant_id = ? and workflow_instance_id = ? and deleted_at is null order by created_at asc limit 20`,
        [tenantId, record.workflowInstanceId],
      )
    : []
  const evidence = lotQualityEvidenceSchema.safeParse(context?.qualityEvidence)
  const actions = lotQualityActionsSchema.safeParse(context?.lotActions)
  return {
    alertId: record.alertId,
    lotNumber: record.lotNumber,
    status: record.status,
    detectedAt: record.detectedAt,
    decidedAt: record.decidedAt,
    sku: lot.found ? lot.sku : null,
    lotStatuses: lotStatuses.map((row) => ({ organizationName: readStringColumn(row, 'name'), status: readStringColumn(row, 'status') })),
    countries: countCountries(claims),
    claims: claims.map((claim) => ({
      claimId: claim.claimId,
      claimNumber: claim.claimNumber,
      status: claim.status,
      country: claim.country,
      customerName: claim.customerName,
      organizationId: claim.organizationId,
    })),
    workflow: workflowRow
      ? { instanceId: String(workflowRow.id), status: readStringColumn(workflowRow, 'status') ?? 'UNKNOWN', currentStepId: readStringColumn(workflowRow, 'current_step_id') }
      : null,
    milestones: SELENA_LOT_ALERT_MILESTONES.map((milestone) => ({
      ...milestone,
      reached: reached.has(milestone.key),
      reachedAt: reached.get(milestone.key) ?? null,
    })),
    evidence: evidence.success ? evidence.data : null,
    actions: actions.success ? actions.data : null,
    decisions: record.decisions,
    pendingTaskId: readStringColumn(taskRow, 'id'),
    pendingTaskOrganization: readTaskOrganization(taskRow),
    agentRuns: agentRunRows.map((row) => ({
      runId: String(row.id),
      agentId: readStringColumn(row, 'agent_id') ?? 'agent',
      status: readStringColumn(row, 'status') ?? 'unknown',
      completedAt: readStringColumn(row, 'completed_at'),
      latencyMs: row.latency_ms === null || row.latency_ms === undefined ? null : Number(row.latency_ms),
      href: `${AGENT_TRACE_HREF_PREFIX}${String(row.id)}`,
    })),
  }
}

function readTaskOrganization(row: Record<string, unknown> | null): { id: string; name: string | null } | null {
  const id = readStringColumn(row, 'organization_id')
  return id ? { id, name: readStringColumn(row, 'organization_name') } : null
}
