import type { AwilixContainer } from 'awilix'
import type { EntityManager } from '@mikro-orm/postgresql'
import { CrmDemoSettings } from '../data/entities'
import { runCommand } from './commands'
import { CRM_DEMO_PIPELINE_NAME, DEFAULT_CURRENCY, STAGE_ICONS, STAGE_KEYS, STAGE_LABELS, contactEmailFor, type StageKey } from './constants'
import type { CrmDemoScope } from './route'
import type { OrderCalculation } from './types'

type Row = Record<string, unknown>

async function queryRows(em: EntityManager, sql: string, params: unknown[]): Promise<Row[]> {
  const rows = await em.getConnection().execute(sql, params as never[])
  return Array.isArray(rows) ? (rows as Row[]) : []
}

export async function ensurePipeline(
  container: AwilixContainer,
  em: EntityManager,
  scope: CrmDemoScope,
  settings: CrmDemoSettings,
): Promise<{ pipelineId: string; stageIds: Record<StageKey, string> }> {
  const existingStages = settings.stageIds ?? null
  if (settings.pipelineId && existingStages && STAGE_KEYS.every((key) => existingStages[key])) {
    const alive = await queryRows(em, 'select id from customer_pipelines where id = ? and organization_id = ?', [settings.pipelineId, scope.organizationId])
    if (alive.length) return { pipelineId: settings.pipelineId, stageIds: existingStages as Record<StageKey, string> }
  }
  const { pipelineId } = await runCommand<Record<string, unknown>, { pipelineId: string }>(container, scope, 'customers.pipelines.create', {
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    name: CRM_DEMO_PIPELINE_NAME,
    isDefault: true,
  })
  const stageIds = {} as Record<StageKey, string>
  let order = 0
  for (const key of STAGE_KEYS) {
    const { stageId } = await runCommand<Record<string, unknown>, { stageId: string }>(container, scope, 'customers.pipeline-stages.create', {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      pipelineId,
      label: STAGE_LABELS[key],
      order: order++,
      icon: STAGE_ICONS[key],
    })
    stageIds[key] = stageId
  }
  settings.pipelineId = pipelineId
  settings.stageIds = stageIds
  await em.flush()
  return { pipelineId, stageIds }
}

export async function ensureCustomer(
  container: AwilixContainer,
  em: EntityManager,
  scope: CrmDemoScope,
  settings: CrmDemoSettings,
  company: string,
  contact: string,
  email?: string,
): Promise<{ companyId: string; personId: string }> {
  const map = { ...(settings.customerMap ?? {}) }
  const known = map[company]
  if (known) {
    const alive = await queryRows(em, 'select id from customer_entities where id in (?, ?) and deleted_at is null', [known.companyId, known.personId])
    if (alive.length === 2) return known
  }
  const domain = company.split(' ')[0].toLowerCase()
  const { entityId: companyId } = await runCommand<Record<string, unknown>, { entityId: string }>(container, scope, 'customers.companies.create', {
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    displayName: company,
    domain: `${domain}.example`,
    industry: 'Construction',
    source: 'crm_demo',
  })
  const [firstName, ...rest] = contact.split(' ')
  const { entityId: personId } = await runCommand<Record<string, unknown>, { entityId: string }>(container, scope, 'customers.people.create', {
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    displayName: contact,
    firstName,
    lastName: rest.join(' ') || firstName,
    primaryEmail: email ?? contactEmailFor(company, contact),
    jobTitle: 'Project manager',
    companyEntityId: companyId,
    source: 'crm_demo',
  })
  map[company] = { companyId, personId }
  settings.customerMap = map
  await em.flush()
  return { companyId, personId }
}

export async function createDeal(
  container: AwilixContainer,
  scope: CrmDemoScope,
  input: { title: string; pipelineId: string; stageId: string; companyId: string; personId: string; valueAmount?: number | null },
): Promise<string> {
  const { dealId } = await runCommand<Record<string, unknown>, { dealId: string }>(container, scope, 'customers.deals.create', {
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    title: input.title,
    pipelineId: input.pipelineId,
    pipelineStageId: input.stageId,
    companyIds: [input.companyId],
    personIds: [input.personId],
    primaryPersonEntityId: input.personId,
    valueAmount: input.valueAmount ?? null,
    valueCurrency: DEFAULT_CURRENCY,
    source: 'crm_demo',
  })
  return dealId
}

export async function updateDeal(
  container: AwilixContainer,
  scope: CrmDemoScope,
  dealId: string,
  patch: { stageId?: string; valueAmount?: number | null },
): Promise<void> {
  const input: Record<string, unknown> = { id: dealId, tenantId: scope.tenantId, organizationId: scope.organizationId }
  if (patch.stageId) input.pipelineStageId = patch.stageId
  if (patch.valueAmount !== undefined) {
    input.valueAmount = patch.valueAmount
    input.valueCurrency = DEFAULT_CURRENCY
  }
  await runCommand(container, scope, 'customers.deals.update', input)
}

export async function deleteDeal(container: AwilixContainer, scope: CrmDemoScope, dealId: string): Promise<void> {
  try {
    await runCommand(container, scope, 'customers.deals.delete', { id: dealId, tenantId: scope.tenantId, organizationId: scope.organizationId })
  } catch {
    return
  }
}

async function quoteStatusEntryId(em: EntityManager, scope: CrmDemoScope, value: string): Promise<string | undefined> {
  const rows = await queryRows(
    em,
    `select e.id from dictionary_entries e join dictionaries d on d.id = e.dictionary_id
      where d.key = 'sales.order_status' and d.organization_id = ? and d.tenant_id = ? and e.value = ? and d.deleted_at is null limit 1`,
    [scope.organizationId, scope.tenantId, value],
  ).catch(() => [])
  const id = rows[0]?.id
  return typeof id === 'string' ? id : undefined
}

export async function createQuote(
  container: AwilixContainer,
  em: EntityManager,
  scope: CrmDemoScope,
  input: {
    quoteNumber: string
    companyId: string | null
    personId: string | null
    companyName: string
    contactName: string
    contactEmail: string
    calculation: OrderCalculation
    orderId: string
    dealId: string | null
    subject: string
  },
): Promise<string> {
  const validFrom = new Date()
  const validUntil = new Date(validFrom.getTime() + input.calculation.validityDays * 86400000)
  const statusEntryId = await quoteStatusEntryId(em, scope, 'draft')
  const { quoteId } = await runCommand<Record<string, unknown>, { quoteId: string }>(container, scope, 'sales.quotes.create', {
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    quoteNumber: input.quoteNumber,
    ...(statusEntryId ? { statusEntryId } : {}),
    ...(input.companyId ? { customerEntityId: input.companyId } : {}),
    ...(input.personId ? { customerContactId: input.personId } : {}),
    customerSnapshot: { displayName: input.companyName, contactName: input.contactName, primaryEmail: input.contactEmail },
    currencyCode: input.calculation.currency,
    validFrom,
    validUntil,
    comments: input.subject,
    externalReference: `crm_demo:${input.orderId}`,
    metadata: { crmDemo: { orderId: input.orderId, dealId: input.dealId, rulesVersion: input.calculation.rulesVersion } },
    lines: input.calculation.lines.map((line, index) => ({
      lineNumber: index + 1,
      kind: line.unit === 'trip' || /delivery/i.test(line.label) ? 'shipping' : 'product',
      name: line.label,
      quantity: line.qty,
      description: `${line.qty} ${line.unit} × ${line.unitPrice.toFixed(2)} ${input.calculation.currency}`,
      unitPriceNet: line.unitPrice,
      unitPriceGross: line.unitPrice,
      totalNetAmount: line.amount,
      totalGrossAmount: line.amount,
      taxRate: 0,
      currencyCode: input.calculation.currency,
    })),
  })
  return quoteId
}

export async function markQuoteSent(container: AwilixContainer, em: EntityManager, scope: CrmDemoScope, quoteId: string): Promise<void> {
  const statusEntryId = await quoteStatusEntryId(em, scope, 'sent')
  if (!statusEntryId) return
  try {
    await runCommand(container, scope, 'sales.quotes.update', { id: quoteId, tenantId: scope.tenantId, organizationId: scope.organizationId, statusEntryId })
  } catch {
    return
  }
}

export async function deleteQuote(container: AwilixContainer, scope: CrmDemoScope, quoteId: string, quoteNumber?: string | null): Promise<void> {
  try {
    if (quoteNumber) {
      await runCommand(container, scope, 'sales.quotes.update', {
        id: quoteId,
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
        quoteNumber: `${quoteNumber}-archived-${Date.now().toString(36)}`,
      })
    }
    await runCommand(container, scope, 'sales.quotes.delete', { id: quoteId, tenantId: scope.tenantId, organizationId: scope.organizationId })
  } catch {
    return
  }
}

export async function loadSettingsRow(em: EntityManager, scope: CrmDemoScope): Promise<CrmDemoSettings | null> {
  return em.findOne(CrmDemoSettings, { tenantId: scope.tenantId, organizationId: scope.organizationId })
}
