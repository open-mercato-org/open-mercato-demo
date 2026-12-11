import type { EntityManager } from '@mikro-orm/postgresql'
import { findOneWithDecryption, findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { WarrantyClaim, WarrantyClaimEvent, WarrantyClaimLine } from '@open-mercato/core/modules/warranty_claims/data/entities'
import {
  CustomerAddress,
  CustomerCompanyProfile,
  CustomerEntity,
} from '@open-mercato/core/modules/customers/data/entities'
import { SELENA_LANGUAGE_FIELD_KEY, SELENA_SEGMENT_FIELD_KEY } from './constants'
import { queryFirst, queryRows, readStringColumn } from './db'
import { findSelenaWeather, SELENA_WEATHER_SOURCE } from './fixtures'
import { findSelenaProduct } from '../seed/products'
import { readDatasheet } from './seedData'
import type { ClaimEvidenceSource } from '../data/validators'

export type SelenaDataScope = { tenantId: string; organizationId: string }

export const CLAIM_LINK_PREFIX = '/backend/warranty_claims/'

function claimSource(claimId: string): ClaimEvidenceSource {
  return { type: 'claim', ref: `${CLAIM_LINK_PREFIX}${claimId}` }
}

function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function toIsoDate(value: unknown): string | null {
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  if (typeof value === 'string' && value.length >= 10) return value.slice(0, 10)
  return null
}

export type SelenaClaimView = {
  found: true
  claimId: string
  claimNumber: string | null
  status: string
  updatedAt: string | null
  customerId: string | null
  customerName: string | null
  contactEmail: string | null
  currencyCode: string | null
  email: string | null
  receivedAt: string | null
  lines: Array<{ sku: string | null; productName: string | null; lotNumber: string | null; qtyClaimed: number | null; creditAmount: number | null; purchaseDate: string | null }>
  attachments: Array<{ id: string; fileName: string; mimeType: string | null; ref: string }>
  sources: ClaimEvidenceSource[]
}

export async function loadSelenaClaim(em: EntityManager, scope: SelenaDataScope, claimId: string): Promise<SelenaClaimView | { found: false }> {
  const claim = await findOneWithDecryption(em, WarrantyClaim, { id: claimId, tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null }, undefined, scope)
  if (!claim) return { found: false }
  const lines = await findWithDecryption(em, WarrantyClaimLine, { claim: claim.id, tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null }, { orderBy: { lineNo: 'asc' } }, scope)
  const attachmentRows = await queryRows<{ id: string; file_name: string; mime_type: string | null; url: string | null }>(
    em,
    'select id, file_name, mime_type, url from attachments where tenant_id = ? and organization_id = ? and entity_id = ? and record_id = ? order by created_at asc',
    [scope.tenantId, scope.organizationId, 'warranty_claims:warranty_claim', claim.id],
  )
  const attachments = attachmentRows.map((row) => ({
    id: String(row.id),
    fileName: row.file_name,
    mimeType: row.mime_type ?? null,
    ref: row.url ?? `/api/attachments/file/${row.id}`,
  }))
  return {
    found: true,
    claimId: claim.id,
    claimNumber: claim.claimNumber ?? null,
    status: claim.status,
    updatedAt: claim.updatedAt ? claim.updatedAt.toISOString() : null,
    customerId: claim.customerId ?? null,
    customerName: claim.customerName ?? null,
    contactEmail: claim.contactEmail ?? null,
    currencyCode: claim.currencyCode ?? null,
    email: (await loadIntakeEmail(em, scope, claim.id)) ?? claim.notes ?? null,
    receivedAt: claim.submittedAt ? claim.submittedAt.toISOString() : null,
    lines: lines.map((line) => ({
      sku: line.sku ?? null,
      productName: line.productName ?? null,
      lotNumber: line.lotNumber ?? null,
      qtyClaimed: toNumber(line.qtyClaimed),
      creditAmount: toNumber(line.creditAmount),
      purchaseDate: toIsoDate(line.purchaseDate),
    })),
    attachments,
    sources: [
      claimSource(claim.id),
      { type: 'email', ref: `${CLAIM_LINK_PREFIX}${claim.id}#email` },
      ...attachments.map((attachment) => ({ type: 'attachment', ref: attachment.ref })),
    ],
  }
}

export type SelenaCustomerView = {
  found: true
  customerId: string
  displayName: string
  domain: string | null
  country: string | null
  city: string | null
  language: string | null
  segment: string | null
  sources: ClaimEvidenceSource[]
}

async function readCompanyCustomFields(em: EntityManager, scope: SelenaDataScope, profileId: string): Promise<Record<string, string>> {
  const rows = await queryRows<{ field_key: string; value_text: string | null }>(
    em,
    `select field_key, value_text from custom_field_values
      where tenant_id = ? and entity_id = ? and record_id = ? and field_key in (?, ?) and deleted_at is null`,
    [scope.tenantId, 'customers:customer_company_profile', profileId, SELENA_SEGMENT_FIELD_KEY, SELENA_LANGUAGE_FIELD_KEY],
  )
  const result: Record<string, string> = {}
  for (const row of rows) if (row.value_text) result[row.field_key] = row.value_text
  return result
}

function emailDomain(value: string): string | null {
  const domain = value.includes('@') ? value.split('@')[1] : value
  const normalized = domain?.trim().toLowerCase()
  return normalized ? normalized : null
}

function normalizeName(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

export async function findSelenaCustomer(
  em: EntityManager,
  scope: { tenantId: string; organizationId: string | null },
  query: { email?: string | null; name?: string | null; customerId?: string | null },
): Promise<SelenaCustomerView | { found: false }> {
  const where = scope.organizationId
    ? { tenantId: scope.tenantId, organizationId: scope.organizationId }
    : { tenantId: scope.tenantId }
  const profiles = await findWithDecryption(em, CustomerCompanyProfile, where, undefined, { tenantId: scope.tenantId, organizationId: scope.organizationId })
  const domain = query.email ? emailDomain(query.email) : null
  const wantedName = query.name ? normalizeName(query.name) : null
  for (const profile of profiles) {
    const entityId = typeof profile.entity === 'object' && profile.entity ? profile.entity.id : null
    if (!entityId) continue
    const entity = await findOneWithDecryption(em, CustomerEntity, { id: entityId, tenantId: scope.tenantId, deletedAt: null }, undefined, { tenantId: scope.tenantId, organizationId: profile.organizationId })
    if (!entity) continue
    const matchesId = query.customerId ? entity.id === query.customerId : false
    const matchesDomain = domain ? (profile.domain ?? '').toLowerCase() === domain : false
    const matchesName = wantedName ? normalizeName(entity.displayName ?? '').includes(wantedName) : false
    if (!matchesId && !matchesDomain && !matchesName) continue
    const addresses = await findWithDecryption(em, CustomerAddress, { entity: entity.id, tenantId: scope.tenantId }, undefined, { tenantId: scope.tenantId, organizationId: profile.organizationId })
    const primary = addresses.find((address) => address.isPrimary) ?? addresses[0] ?? null
    const fields = await readCompanyCustomFields(em, { tenantId: scope.tenantId, organizationId: profile.organizationId }, profile.id)
    return {
      found: true,
      customerId: entity.id,
      displayName: entity.displayName,
      domain: profile.domain ?? null,
      country: primary?.country ?? null,
      city: primary?.city ?? null,
      language: fields[SELENA_LANGUAGE_FIELD_KEY] ?? null,
      segment: fields[SELENA_SEGMENT_FIELD_KEY] ?? null,
      sources: [{ type: 'customer', ref: `/backend/customers/companies/${entity.id}` }],
    }
  }
  return { found: false }
}

export async function findSelenaCustomerScopeByEmail(
  em: EntityManager,
  tenantId: string,
  email: string,
): Promise<{ customerId: string; organizationId: string } | null> {
  const domain = emailDomain(email)
  if (!domain) return null
  const profiles = await findWithDecryption(em, CustomerCompanyProfile, { tenantId }, undefined, { tenantId, organizationId: null })
  const match = profiles.find((profile) => (profile.domain ?? '').toLowerCase() === domain)
  const entityId = match && typeof match.entity === 'object' && match.entity ? match.entity.id : null
  return match && entityId ? { customerId: entityId, organizationId: match.organizationId } : null
}

export async function readCustomerSegment(em: EntityManager, tenantId: string, customerId: string | null): Promise<'standard' | 'strategic' | null> {
  if (!customerId) return null
  const row = await queryFirst(
    em,
    `select v.value_text from custom_field_values v
       join customer_companies c on c.id::text = v.record_id and c.tenant_id = v.tenant_id
      where v.tenant_id = ? and c.entity_id = ? and v.entity_id = ? and v.field_key = ? and v.deleted_at is null
      limit 1`,
    [tenantId, customerId, 'customers:customer_company_profile', SELENA_SEGMENT_FIELD_KEY],
  )
  const value = readStringColumn(row, 'value_text')
  return value === 'strategic' || value === 'standard' ? value : null
}

export type SelenaInvoiceView = {
  found: true
  invoiceId: string
  invoiceNumber: string
  issueDate: string | null
  currencyCode: string
  customerId: string | null
  lines: Array<{ sku: string | null; name: string | null; quantity: number | null; unitPriceNet: number | null; lotNumber: string | null }>
  sources: ClaimEvidenceSource[]
}

export async function findSelenaInvoice(
  em: EntityManager,
  scope: SelenaDataScope,
  invoiceNumber: string,
  customerId: string | null,
): Promise<SelenaInvoiceView | { found: false }> {
  const invoice = await queryFirst(
    em,
    `select i.id, i.order_id, i.invoice_number, i.issue_date, i.currency_code, o.customer_entity_id
       from sales_invoices i
       left join sales_orders o on o.id = i.order_id and o.tenant_id = i.tenant_id
      where i.tenant_id = ? and i.organization_id = ? and i.invoice_number = ? and i.deleted_at is null
      limit 1`,
    [scope.tenantId, scope.organizationId, invoiceNumber.trim()],
  )
  const invoiceId = readStringColumn(invoice, 'id')
  if (!invoice || !invoiceId) return { found: false }
  const invoiceCustomer = readStringColumn(invoice, 'customer_entity_id')
  if (customerId && invoiceCustomer && invoiceCustomer !== customerId) return { found: false }
  const lines = await queryRows<{ sku: string | null; name: string | null; quantity: string | number | null; unit_price_net: string | number | null; metadata: Record<string, unknown> | null }>(
    em,
    `select sku, name, quantity, unit_price_net, metadata from sales_invoice_lines
      where tenant_id = ? and organization_id = ? and invoice_id = ? order by line_number asc`,
    [scope.tenantId, scope.organizationId, invoiceId],
  )
  return {
    found: true,
    invoiceId,
    invoiceNumber: readStringColumn(invoice, 'invoice_number') ?? invoiceNumber,
    issueDate: toIsoDate(invoice.issue_date),
    currencyCode: readStringColumn(invoice, 'currency_code') ?? 'EUR',
    customerId: invoiceCustomer,
    lines: lines.map((line) => {
      const lotNumber = line.metadata && typeof line.metadata.lotNumber === 'string' ? line.metadata.lotNumber : null
      const sku = line.sku ?? (line.metadata && typeof line.metadata.sku === 'string' ? line.metadata.sku : null)
      return { sku, name: line.name ?? null, quantity: toNumber(line.quantity), unitPriceNet: toNumber(line.unit_price_net), lotNumber }
    }),
    sources: [{ type: 'invoice', ref: readStringColumn(invoice, 'order_id') ? `/backend/sales/documents/${readStringColumn(invoice, 'order_id')}` : `invoice:${invoiceNumber.trim()}` }],
  }
}

export type SelenaProductView = {
  found: true
  productId: string
  sku: string
  title: string
  productKind: string | null
  applicationTempC: { minC: number; maxC: number } | null
  listPriceNet: number | null
  datasheet: { attachmentId: string | null; fileName: string | null; text: string | null }
  sources: ClaimEvidenceSource[]
}

function readTempRange(value: unknown): { minC: number; maxC: number } | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  const minC = toNumber(record.minC)
  const maxC = toNumber(record.maxC)
  return minC !== null && maxC !== null ? { minC, maxC } : null
}

export async function getSelenaProduct(em: EntityManager, scope: SelenaDataScope, sku: string): Promise<SelenaProductView | { found: false }> {
  const product = await queryFirst(
    em,
    'select id, sku, title, metadata from catalog_products where tenant_id = ? and organization_id = ? and sku = ? and deleted_at is null limit 1',
    [scope.tenantId, scope.organizationId, sku.trim()],
  )
  const productId = readStringColumn(product, 'id')
  if (!product || !productId) return { found: false }
  const metadata = (product.metadata && typeof product.metadata === 'object' ? product.metadata : {}) as Record<string, unknown>
  const attachment = await queryFirst(
    em,
    `select id, file_name, url from attachments where tenant_id = ? and organization_id = ? and entity_id = ? and record_id = ?
      order by created_at asc limit 1`,
    [scope.tenantId, scope.organizationId, 'catalog:catalog_product', productId],
  )
  const seed = findSelenaProduct(sku.trim())
  let text: string | null = null
  if (seed) {
    try {
      text = readDatasheet(seed.datasheet)
    } catch {
      text = null
    }
  }
  const attachmentId = readStringColumn(attachment, 'id')
  const sources: ClaimEvidenceSource[] = [{ type: 'product', ref: `/backend/catalog/products/${productId}` }]
  if (attachmentId) sources.push({ type: 'datasheet', ref: readStringColumn(attachment, 'url') ?? `/api/attachments/file/${attachmentId}` })
  return {
    found: true,
    productId,
    sku: readStringColumn(product, 'sku') ?? sku,
    title: readStringColumn(product, 'title') ?? sku,
    productKind: typeof metadata.productKind === 'string' ? metadata.productKind : null,
    applicationTempC: readTempRange(metadata.applicationTempC),
    listPriceNet: toNumber(metadata.listPriceNet),
    datasheet: { attachmentId, fileName: readStringColumn(attachment, 'file_name'), text },
    sources,
  }
}

export type SelenaLotView = {
  found: true
  lotNumber: string
  sku: string | null
  status: string | null
  manufacturedAt: string | null
  expiresAt: string | null
  balances: Array<{ warehouseCode: string | null; city: string | null; country: string | null; quantityOnHand: number | null }>
  sources: ClaimEvidenceSource[]
}

export async function getSelenaLot(em: EntityManager, tenantId: string, lotNumber: string): Promise<SelenaLotView | { found: false }> {
  const lots = await queryRows<{ id: string; sku: string | null; status: string | null; manufactured_at: unknown; expires_at: unknown }>(
    em,
    'select id, sku, status, manufactured_at, expires_at from wms_inventory_lots where tenant_id = ? and lot_number = ? and deleted_at is null order by created_at asc',
    [tenantId, lotNumber.trim()],
  )
  if (lots.length === 0) return { found: false }
  const lotIds = lots.map((lot) => String(lot.id))
  const placeholders = lotIds.map(() => '?').join(', ')
  const balances = await queryRows<{ code: string | null; city: string | null; country: string | null; quantity_on_hand: string | number | null }>(
    em,
    `select w.code, w.city, w.country, b.quantity_on_hand
       from wms_inventory_balances b
       join wms_warehouses w on w.id = b.warehouse_id and w.tenant_id = b.tenant_id
      where b.tenant_id = ? and b.lot_id in (${placeholders}) and b.deleted_at is null
      order by w.code asc`,
    [tenantId, ...lotIds],
  )
  const first = lots[0]
  return {
    found: true,
    lotNumber: lotNumber.trim(),
    sku: first.sku ?? null,
    status: first.status ?? null,
    manufacturedAt: toIsoDate(first.manufactured_at),
    expiresAt: toIsoDate(first.expires_at),
    balances: balances.map((row) => ({ warehouseCode: row.code, city: row.city, country: row.country, quantityOnHand: toNumber(row.quantity_on_hand) })),
    sources: [{ type: 'lot', ref: `/backend/wms/lot/${String(first.id)}` }],
  }
}

export type SelenaWeatherView = {
  found: boolean
  city: string
  date: string
  tempC: number | null
  minC: number | null
  maxC: number | null
  conditions: string | null
  mock: true
  sources: ClaimEvidenceSource[]
}

export function getSelenaWeather(city: string, date: string): SelenaWeatherView {
  const entry = findSelenaWeather(city, date)
  const ref = `${SELENA_WEATHER_SOURCE}: ${entry ? `${entry.city} ${entry.date}` : 'no data'}`
  return {
    found: Boolean(entry),
    city: entry?.city ?? city,
    date: entry?.date ?? date.slice(0, 10),
    tempC: entry?.tempC ?? null,
    minC: entry?.minC ?? null,
    maxC: entry?.maxC ?? null,
    conditions: entry?.conditions ?? null,
    mock: true,
    sources: [{ type: 'weather_mock', ref }],
  }
}

export type SelenaLotClaimsView = {
  lotNumber: string
  days: number
  count: number
  claims: Array<{ claimId: string; claimNumber: string | null; status: string; createdAt: string | null; isCurrent: boolean }>
  sources: ClaimEvidenceSource[]
}

export async function listSelenaClaimsForLot(
  em: EntityManager,
  tenantId: string,
  lotNumber: string,
  days: number,
  excludeClaimId: string | null,
  now: Date = new Date(),
): Promise<SelenaLotClaimsView> {
  const since = new Date(now.getTime() - days * 24 * 60 * 60 * 1000)
  const rows = await queryRows<{ id: string; claim_number: string | null; status: string; created_at: unknown }>(
    em,
    `select distinct c.id, c.claim_number, c.status, c.created_at
       from warranty_claim_lines l
       join warranty_claims c on c.id = l.claim_id and c.tenant_id = l.tenant_id
      where l.tenant_id = ? and l.lot_number = ? and l.deleted_at is null and c.deleted_at is null and c.created_at >= ?
      order by c.created_at asc`,
    [tenantId, lotNumber.trim(), since],
  )
  const claims = rows.map((row) => ({
    claimId: String(row.id),
    claimNumber: row.claim_number ?? null,
    status: row.status,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : typeof row.created_at === 'string' ? row.created_at : null,
    isCurrent: excludeClaimId !== null && String(row.id) === excludeClaimId,
  }))
  const others = claims.filter((claim) => !claim.isCurrent)
  return {
    lotNumber: lotNumber.trim(),
    days,
    count: others.length,
    claims,
    sources: others.map((claim) => claimSource(claim.claimId)),
  }
}

export const SELENA_STATUS_MAPPING = [
  { status: 'rejected_application_error', omStatus: 'rejected', rejectionReasonCode: 'application_error', note: 'in_review → rejected with rejection reason application_error' },
  { status: 'accepted', omStatus: 'approved', rejectionReasonCode: null, note: 'in_review → approved' },
  { status: 'lab_test_required', omStatus: 'in_review', rejectionReasonCode: null, note: 'stays in_review; claim escalated for a lab test' },
  { status: 'need_more_info', omStatus: 'info_requested', rejectionReasonCode: null, note: 'in_review → info_requested' },
] as const

export async function findAccessibleClaimOrganizationId(
  em: EntityManager,
  tenantId: string,
  claimId: string,
  allowedOrganizationIds: readonly string[] | null,
): Promise<string | null> {
  const row = await queryFirst<Record<string, unknown>>(
    em,
    'select organization_id::text as organization_id from warranty_claims where id = ? and tenant_id = ? and deleted_at is null',
    [claimId, tenantId],
  )
  const organizationId = readStringColumn(row, 'organization_id')
  if (!organizationId) return null
  if (allowedOrganizationIds && !allowedOrganizationIds.includes(organizationId)) return null
  return organizationId
}

const INTAKE_EMAIL_PREFIX = 'From: '

export async function loadIntakeEmail(em: EntityManager, scope: SelenaDataScope, claimId: string): Promise<string | null> {
  const comments = await findWithDecryption(
    em,
    WarrantyClaimEvent,
    { claim: claimId, tenantId: scope.tenantId, organizationId: scope.organizationId, kind: 'comment' },
    { orderBy: { createdAt: 'asc' }, limit: 5 },
    scope,
  )
  const intake = comments.find((event) => typeof event.body === 'string' && event.body.startsWith(INTAKE_EMAIL_PREFIX))
  return intake?.body ?? null
}
