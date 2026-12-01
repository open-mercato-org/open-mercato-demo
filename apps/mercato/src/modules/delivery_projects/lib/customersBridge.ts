import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import type { CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { findOneWithDecryption, findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import {
  CustomerDeal,
  CustomerDealCompanyLink,
  CustomerDealPersonLink,
  CustomerEntity,
} from '@open-mercato/core/modules/customers/data/entities'
import { BIZDEV_DEAL_SOURCE } from '../data/constants'
import type { CreateDealRequest } from './leadConversion'
import type { WonDealSnapshot } from './dealWon'
import { toDateOnly } from './milestones'
import { executeCommand, type DeliveryScope } from './runtime'

const CLOSED_DEAL_STATUSES = ['win', 'won', 'lost', 'loose', 'closed']

function readRelationId(value: unknown): string | null {
  if (typeof value === 'string') return value
  if (value && typeof value === 'object' && 'id' in value) {
    const id = (value as { id?: unknown }).id
    return typeof id === 'string' ? id : null
  }
  return null
}

export async function loadCustomerEntities(
  em: EntityManager,
  scope: DeliveryScope,
  ids: string[],
): Promise<Map<string, { id: string; displayName: string; kind: string; lifecycleStage: string | null }>> {
  const unique = Array.from(new Set(ids.filter((id) => typeof id === 'string' && id.length > 0)))
  const result = new Map<string, { id: string; displayName: string; kind: string; lifecycleStage: string | null }>()
  if (unique.length === 0) return result
  const rows = await findWithDecryption(
    em,
    CustomerEntity,
    { id: { $in: unique }, tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null } as FilterQuery<CustomerEntity>,
    {},
    scope,
  )
  for (const row of rows) {
    result.set(row.id, {
      id: row.id,
      displayName: row.displayName,
      kind: String(row.kind),
      lifecycleStage: row.lifecycleStage ?? null,
    })
  }
  return result
}

export async function loadDisplayNames(
  em: EntityManager,
  scope: DeliveryScope,
  personId: string,
  companyId: string | null,
): Promise<{ person: string | null; company: string | null }> {
  const entities = await loadCustomerEntities(em, scope, companyId ? [personId, companyId] : [personId])
  return {
    person: entities.get(personId)?.displayName ?? null,
    company: companyId ? entities.get(companyId)?.displayName ?? null : null,
  }
}

export async function readCompanyLifecycle(em: EntityManager, scope: DeliveryScope, companyId: string): Promise<string | null> {
  const company = await findOneWithDecryption(
    em,
    CustomerEntity,
    { id: companyId, tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null } as FilterQuery<CustomerEntity>,
    {},
    scope,
  )
  return company?.lifecycleStage ?? null
}

export async function findOpenDealForPerson(
  em: EntityManager,
  scope: DeliveryScope,
  personId: string,
  pipelineId: string | null,
): Promise<string | null> {
  const dealFilter: Record<string, unknown> = {
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    deletedAt: null,
    closureOutcome: null,
    status: { $nin: CLOSED_DEAL_STATUSES },
  }
  if (pipelineId) dealFilter.pipelineId = pipelineId
  else dealFilter.source = BIZDEV_DEAL_SOURCE
  const links = await findWithDecryption(
    em,
    CustomerDealPersonLink,
    { person: personId, deal: dealFilter } as FilterQuery<CustomerDealPersonLink>,
    { orderBy: { createdAt: 'asc' } },
    scope,
  )
  for (const link of links) {
    const dealId = readRelationId(link.deal)
    if (dealId) return dealId
  }
  return null
}

export async function loadWonDeal(em: EntityManager, scope: DeliveryScope, dealId: string): Promise<WonDealSnapshot | null> {
  const deal = await findOneWithDecryption(
    em,
    CustomerDeal,
    { id: dealId, tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null } as FilterQuery<CustomerDeal>,
    {},
    scope,
  )
  if (!deal) return null
  const [companyLinks, personLinks] = await Promise.all([
    findWithDecryption(
      em,
      CustomerDealCompanyLink,
      { deal: deal.id } as FilterQuery<CustomerDealCompanyLink>,
      { orderBy: { createdAt: 'asc' } },
      scope,
    ),
    findWithDecryption(
      em,
      CustomerDealPersonLink,
      { deal: deal.id } as FilterQuery<CustomerDealPersonLink>,
      { orderBy: { isPrimary: 'desc', createdAt: 'asc' } },
      scope,
    ),
  ])
  return {
    id: deal.id,
    title: deal.title,
    pipelineId: deal.pipelineId ?? null,
    ownerUserId: deal.ownerUserId ?? null,
    companyIds: companyLinks.map((link) => readRelationId(link.company)).filter((id): id is string => !!id),
    personIds: personLinks.map((link) => readRelationId(link.person)).filter((id): id is string => !!id),
    wonDate: toDateOnly(deal.updatedAt) ?? toDateOnly(new Date()) ?? new Date().toISOString().slice(0, 10),
  }
}

export async function createCrmDeal(ctx: CommandRuntimeContext, scope: DeliveryScope, request: CreateDealRequest): Promise<string> {
  const input: Record<string, unknown> = {
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    title: request.title,
    status: 'open',
    source: request.source,
    personIds: request.personIds,
    companyIds: request.companyIds,
    primaryPersonEntityId: request.personIds[0] ?? null,
  }
  if (request.pipelineId) input.pipelineId = request.pipelineId
  if (request.pipelineStageId) input.pipelineStageId = request.pipelineStageId
  if (request.ownerUserId) input.ownerUserId = request.ownerUserId
  const result = await executeCommand<Record<string, unknown>, { dealId: string }>(ctx, 'customers.deals.create', input)
  return result.dealId
}

export async function setCompanyLifecycleStage(
  ctx: CommandRuntimeContext,
  scope: DeliveryScope,
  companyId: string,
  lifecycleStage: string,
): Promise<void> {
  await executeCommand<Record<string, unknown>, unknown>(ctx, 'customers.companies.update', {
    id: companyId,
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    lifecycleStage,
  })
}
