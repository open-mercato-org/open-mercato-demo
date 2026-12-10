import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { EntityManager } from '@mikro-orm/postgresql'
import type { AppContainer } from '@open-mercato/shared/lib/di/container'
import type { CacheStrategy } from '@open-mercato/cache/types'
import type { DataEngine } from '@open-mercato/shared/lib/data/engine'
import { Organization } from '@open-mercato/core/modules/directory/data/entities'
import { installCustomEntitiesFromModules } from '@open-mercato/core/modules/entities/lib/install-from-ce'
import { createAttachmentFromBuffer } from '@open-mercato/core/modules/attachments/lib/createFromBuffer'
import { buildAttachmentImageUrl, slugifyAttachmentFileName } from '@open-mercato/core/modules/attachments/lib/imageUrls'
import {
  readEnabledWorkflowCommandIds,
  resolveWorkflowCommandConfigService,
  writeEnabledWorkflowCommandIds,
} from '@open-mercato/core/modules/workflows/lib/workflow-command-settings'
import {
  SELENA_COMPANY_ENTITY_ID,
  SELENA_DEMO_CURRENCY,
  SELENA_LANGUAGE_FIELD_KEY,
  SELENA_ORGS,
  SELENA_PRODUCT_ENTITY_ID,
  SELENA_REJECTION_REASON_APPLICATION_ERROR,
  SELENA_SEGMENT_FIELD_KEY,
  SELENA_WORKFLOW_SAFE_COMMAND_IDS,
  type SelenaOrgKey,
} from './constants'
import { queryFirst, readStringColumn } from './db'
import { runSelenaCommand, type SelenaScope } from './commandContext'
import type { SeedLogger, SelenaTenantState } from './seedTenant'
import { SELENA_PRODUCTS, type SelenaProductSeed } from '../seed/products'
import { SELENA_CUSTOMERS, type SelenaCustomerSeed } from '../seed/customers'
import { SELENA_LOTS } from '../seed/lots'
import { SELENA_INVOICES, type SelenaInvoiceSeed } from '../seed/invoices'

export const SELENA_SOURCE_PREFIX = 'selena_demo:'

const REJECTION_REASON_DICTIONARY_KEY = 'warranty_claims.warranty_claim_rejection_reason'

const ORG_TAX_RATES: Record<SelenaOrgKey, number> = { pl: 23, iberia: 23, ro: 19 }

const DEFAULT_LOCATION_CODE = 'A-01-01'

type SeededProduct = { productId: string; variantId: string; seed: SelenaProductSeed }

type SeedRunContext = {
  em: EntityManager
  container: AppContainer
  tenant: SelenaTenantState
  log: SeedLogger
}

function scopeFor(tenant: SelenaTenantState, orgKey: SelenaOrgKey): SelenaScope {
  return { tenantId: tenant.tenantId, organizationId: tenant.orgIds[orgKey] }
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100
}

export function resolveDatasheetDirectory(): string | null {
  const candidates = [
    path.join(process.cwd(), 'src', 'modules', 'selena_demo', 'seed', 'datasheets'),
    path.join(process.cwd(), 'apps', 'mercato', 'src', 'modules', 'selena_demo', 'seed', 'datasheets'),
  ]
  return candidates.find((candidate) => fs.existsSync(candidate)) ?? null
}

const SELENA_LOGO_FILE = 'selena-logo.png'
const SELENA_ORGANIZATION_ENTITY_ID = 'directory:organization'

function readSelenaLogo(): Buffer {
  const candidates = [
    path.join(process.cwd(), 'src', 'modules', 'selena_demo', 'components', 'brand', SELENA_LOGO_FILE),
    path.join(process.cwd(), 'apps', 'mercato', 'src', 'modules', 'selena_demo', 'components', 'brand', SELENA_LOGO_FILE),
  ]
  const found = candidates.find((candidate) => fs.existsSync(candidate))
  if (!found) throw new Error('[internal] Selena demo logo not found')
  return fs.readFileSync(found)
}

const ATTACHMENT_IMAGE_URL_PREFIX = '/api/attachments/image/'

async function logoAttachmentExists(ctx: SeedRunContext, scope: SelenaScope, logoUrl: string): Promise<boolean> {
  if (!logoUrl.startsWith(ATTACHMENT_IMAGE_URL_PREFIX)) return true
  const attachmentId = decodeURIComponent(logoUrl.slice(ATTACHMENT_IMAGE_URL_PREFIX.length).split(/[/?]/)[0] ?? '')
  if (!attachmentId) return false
  const row = await queryFirst(
    ctx.em,
    'select id from attachments where id::text = ? and tenant_id = ? limit 1',
    [attachmentId, scope.tenantId],
  )
  return readStringColumn(row, 'id') !== null
}

async function ensureOrganizationLogo(ctx: SeedRunContext, orgKey: SelenaOrgKey): Promise<boolean> {
  const scope = scopeFor(ctx.tenant, orgKey)
  const organization = await ctx.em.findOne(Organization, { id: scope.organizationId, tenant: scope.tenantId, deletedAt: null })
  if (!organization) return false
  if (organization.logoUrl && await logoAttachmentExists(ctx, scope, organization.logoUrl)) return false
  const attachment = await createAttachmentFromBuffer({
    em: ctx.em.fork(),
    dataEngine: ctx.container.resolve<DataEngine>('dataEngine'),
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    entityId: SELENA_ORGANIZATION_ENTITY_ID,
    recordId: scope.organizationId,
    fileName: SELENA_LOGO_FILE,
    mimeType: 'image/png',
    buffer: readSelenaLogo(),
  })
  organization.logoUrl = `/api/attachments/image/${encodeURIComponent(attachment.id)}`
  organization.logoPreserveAspectRatio = true
  await ctx.em.persist(organization).flush()
  return true
}

export function resolveProductImagePath(sku: string): string | null {
  const candidates = [
    path.join(process.cwd(), 'src', 'modules', 'selena_demo', 'seed', 'images', `${sku}.png`),
    path.join(process.cwd(), 'apps', 'mercato', 'src', 'modules', 'selena_demo', 'seed', 'images', `${sku}.png`),
  ]
  return candidates.find((candidate) => fs.existsSync(candidate)) ?? null
}

export function readDatasheet(fileName: string): string {
  const directory = resolveDatasheetDirectory()
  if (!directory) throw new Error('[internal] Selena demo datasheet directory not found')
  return fs.readFileSync(path.join(directory, fileName), 'utf8')
}

async function ensureCustomFieldDefinitions(ctx: SeedRunContext): Promise<void> {
  let cache: CacheStrategy | null = null
  try {
    cache = ctx.container.resolve<CacheStrategy>('cache')
  } catch {
    cache = null
  }
  await installCustomEntitiesFromModules(ctx.em, cache, {
    entityIds: [SELENA_COMPANY_ENTITY_ID],
    tenantIds: [ctx.tenant.tenantId],
    includeGlobal: false,
  })
}

async function ensureRejectionReason(ctx: SeedRunContext, orgKey: SelenaOrgKey): Promise<void> {
  const scope = scopeFor(ctx.tenant, orgKey)
  const dictionary = await queryFirst(
    ctx.em,
    'select id from dictionaries where tenant_id = ? and organization_id = ? and key = ? and deleted_at is null limit 1',
    [scope.tenantId, scope.organizationId, REJECTION_REASON_DICTIONARY_KEY],
  )
  const dictionaryId = readStringColumn(dictionary, 'id')
  if (!dictionaryId) {
    ctx.log(`  rejection-reason dictionary missing in ${orgKey}; skipped`)
    return
  }
  const existing = await queryFirst(
    ctx.em,
    'select id from dictionary_entries where dictionary_id = ? and tenant_id = ? and organization_id = ? and normalized_value = ? limit 1',
    [dictionaryId, scope.tenantId, scope.organizationId, SELENA_REJECTION_REASON_APPLICATION_ERROR],
  )
  if (existing) return
  await runSelenaCommand(ctx.container, scope, 'dictionaries.entries.create', {
    dictionaryId,
    value: SELENA_REJECTION_REASON_APPLICATION_ERROR,
    label: 'Application error',
  })
}

async function disableAutoApprove(ctx: SeedRunContext, orgKey: SelenaOrgKey): Promise<void> {
  const scope = scopeFor(ctx.tenant, orgKey)
  await runSelenaCommand(ctx.container, scope, 'warranty_claims.settings.save', {
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    autoApproveEnabled: false,
  })
}

export async function enableSelenaWorkflowCommands(container: AppContainer, tenantId: string): Promise<string[]> {
  const service = resolveWorkflowCommandConfigService(container)
  if (!service) throw new Error('[internal] moduleConfigService is unavailable; cannot enable workflow-safe commands')
  const current = (await readEnabledWorkflowCommandIds(service, tenantId)) ?? []
  const next = Array.from(new Set([...current, ...SELENA_WORKFLOW_SAFE_COMMAND_IDS]))
  await writeEnabledWorkflowCommandIds(service, tenantId, next)
  return next
}

async function findProduct(ctx: SeedRunContext, scope: SelenaScope, sku: string): Promise<SeededProduct | null> {
  const row = await queryFirst(
    ctx.em,
    `select p.id as product_id, v.id as variant_id
       from catalog_products p
       left join catalog_product_variants v
         on v.product_id = p.id and v.deleted_at is null and v.sku = ?
      where p.tenant_id = ? and p.organization_id = ? and p.sku = ? and p.deleted_at is null
      limit 1`,
    [sku, scope.tenantId, scope.organizationId, sku],
  )
  const productId = readStringColumn(row, 'product_id')
  const variantId = readStringColumn(row, 'variant_id')
  const seed = SELENA_PRODUCTS.find((product) => product.sku === sku)
  if (!productId || !variantId || !seed) return null
  return { productId, variantId, seed }
}

async function ensureProduct(ctx: SeedRunContext, orgKey: SelenaOrgKey, seed: SelenaProductSeed): Promise<SeededProduct> {
  const scope = scopeFor(ctx.tenant, orgKey)
  const existing = await findProduct(ctx, scope, seed.sku)
  if (existing) {
    await ensureProductImage(ctx, scope, existing.productId, seed.sku)
    return existing
  }
  const productRow = await queryFirst(
    ctx.em,
    'select id from catalog_products where tenant_id = ? and organization_id = ? and sku = ? and deleted_at is null limit 1',
    [scope.tenantId, scope.organizationId, seed.sku],
  )
  let productId = readStringColumn(productRow, 'id')
  if (!productId) {
    const created = await runSelenaCommand<Record<string, unknown>, { productId: string }>(ctx.container, scope, 'catalog.products.create', {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      title: seed.title,
      sku: seed.sku,
      description: `Demo product (${seed.kind}). Application temperature: ${seed.applicationTempC ? `${seed.applicationTempC.minC}°C to ${seed.applicationTempC.maxC}°C` : 'n/a'}.`,
      productType: 'simple',
      primaryCurrencyCode: SELENA_DEMO_CURRENCY,
      defaultUnit: seed.unit,
      isActive: true,
      metadata: {
        selenaDemo: true,
        productKind: seed.kind,
        applicationTempC: seed.applicationTempC,
        listPriceNet: seed.unitPriceNet,
      },
    })
    productId = created.productId
    const dataEngine = ctx.container.resolve<DataEngine>('dataEngine')
    await createAttachmentFromBuffer({
      em: ctx.em.fork(),
      dataEngine,
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      entityId: SELENA_PRODUCT_ENTITY_ID,
      recordId: productId,
      fileName: `${seed.sku}-technical-data-sheet.md`,
      mimeType: 'text/markdown',
      buffer: Buffer.from(readDatasheet(seed.datasheet), 'utf8'),
    })
  }
  await runSelenaCommand(ctx.container, scope, 'catalog.variants.create', {
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    productId,
    name: seed.title,
    sku: seed.sku,
    isDefault: true,
    isActive: true,
  })
  const seeded = await findProduct(ctx, scope, seed.sku)
  if (!seeded) throw new Error(`[internal] Product ${seed.sku} was not created in ${orgKey}`)
  await ensureProductImage(ctx, scope, seeded.productId, seed.sku)
  return seeded
}

async function ensureProductImage(ctx: SeedRunContext, scope: SelenaScope, productId: string, sku: string): Promise<boolean> {
  const row = await queryFirst(
    ctx.em,
    'select default_media_id from catalog_products where id = ? and tenant_id = ? and organization_id = ? limit 1',
    [productId, scope.tenantId, scope.organizationId],
  )
  if (readStringColumn(row, 'default_media_id')) return false
  const imagePath = resolveProductImagePath(sku)
  if (!imagePath) {
    ctx.log(`  product image for ${sku} not found; skipped`)
    return false
  }
  const fileName = `${sku}.png`
  const attachment = await createAttachmentFromBuffer({
    em: ctx.em.fork(),
    dataEngine: ctx.container.resolve<DataEngine>('dataEngine'),
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    entityId: SELENA_PRODUCT_ENTITY_ID,
    recordId: productId,
    fileName,
    mimeType: 'image/png',
    buffer: fs.readFileSync(imagePath),
  })
  await runSelenaCommand(ctx.container, scope, 'catalog.products.update', {
    id: productId,
    defaultMediaId: attachment.id,
    defaultMediaUrl: buildAttachmentImageUrl(attachment.id, { slug: slugifyAttachmentFileName(fileName, 'media') }),
  })
  return true
}

async function findCustomerEntityId(ctx: SeedRunContext, scope: SelenaScope, source: string): Promise<string | null> {
  const row = await queryFirst(
    ctx.em,
    'select id from customer_entities where tenant_id = ? and organization_id = ? and source = ? and deleted_at is null limit 1',
    [scope.tenantId, scope.organizationId, source],
  )
  return readStringColumn(row, 'id')
}

async function ensureCustomer(ctx: SeedRunContext, seed: SelenaCustomerSeed): Promise<string> {
  const scope = scopeFor(ctx.tenant, seed.orgKey)
  const companySource = `${SELENA_SOURCE_PREFIX}${seed.key}`
  let companyEntityId = await findCustomerEntityId(ctx, scope, companySource)
  if (!companyEntityId) {
    await runSelenaCommand(ctx.container, scope, 'customers.companies.create', {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      displayName: seed.displayName,
      legalName: seed.legalName,
      domain: seed.domain,
      primaryEmail: seed.primaryEmail,
      primaryPhone: seed.primaryPhone,
      taxId: seed.taxId,
      industry: 'Building materials distribution',
      source: companySource,
      lifecycleStage: 'customer',
      description: `Demo distributor (${seed.country}, language: ${seed.language}).`,
      customFields: {
        [SELENA_SEGMENT_FIELD_KEY]: seed.segment,
        [SELENA_LANGUAGE_FIELD_KEY]: seed.language,
      },
    })
    companyEntityId = await findCustomerEntityId(ctx, scope, companySource)
    if (!companyEntityId) throw new Error(`[internal] Company ${seed.key} was not created`)
    await runSelenaCommand(ctx.container, scope, 'customers.addresses.create', {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      entityId: companyEntityId,
      name: 'Headquarters',
      purpose: 'billing',
      companyName: seed.legalName,
      addressLine1: seed.address.addressLine1,
      city: seed.address.city,
      region: seed.address.region ?? undefined,
      postalCode: seed.address.postalCode,
      country: seed.country,
      isPrimary: true,
    })
  }
  const contactSource = `${companySource}:contact`
  const contactId = await findCustomerEntityId(ctx, scope, contactSource)
  if (!contactId) {
    await runSelenaCommand(ctx.container, scope, 'customers.people.create', {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      firstName: seed.contact.firstName,
      lastName: seed.contact.lastName,
      displayName: `${seed.contact.firstName} ${seed.contact.lastName}`,
      jobTitle: seed.contact.jobTitle,
      primaryEmail: seed.contact.email,
      primaryPhone: seed.contact.phone,
      companyEntityId,
      source: contactSource,
    })
  }
  return companyEntityId
}

async function findWarehouse(ctx: SeedRunContext, scope: SelenaScope, code: string): Promise<{ warehouseId: string; locationId: string | null } | null> {
  const row = await queryFirst(
    ctx.em,
    `select w.id as warehouse_id, l.id as location_id
       from wms_warehouses w
       left join wms_warehouse_locations l
         on l.warehouse_id = w.id and l.code = ? and l.deleted_at is null
      where w.tenant_id = ? and w.organization_id = ? and w.code = ? and w.deleted_at is null
      limit 1`,
    [DEFAULT_LOCATION_CODE, scope.tenantId, scope.organizationId, code],
  )
  const warehouseId = readStringColumn(row, 'warehouse_id')
  if (!warehouseId) return null
  return { warehouseId, locationId: readStringColumn(row, 'location_id') }
}

async function ensureWarehouse(ctx: SeedRunContext, orgKey: SelenaOrgKey): Promise<{ warehouseId: string; locationId: string }> {
  const scope = scopeFor(ctx.tenant, orgKey)
  const org = SELENA_ORGS.find((entry) => entry.key === orgKey)
  if (!org) throw new Error(`[internal] Unknown Selena org ${orgKey}`)
  let found = await findWarehouse(ctx, scope, org.warehouse.code)
  if (!found) {
    await runSelenaCommand(ctx.container, scope, 'wms.warehouses.create', {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      name: org.warehouse.name,
      code: org.warehouse.code,
      isActive: true,
      isPrimary: true,
      addressLine1: org.warehouse.addressLine1,
      city: org.warehouse.city,
      postalCode: org.warehouse.postalCode,
      country: org.warehouse.country,
      timezone: org.warehouse.timezone,
    })
    found = await findWarehouse(ctx, scope, org.warehouse.code)
  }
  if (!found) throw new Error(`[internal] Warehouse ${org.warehouse.code} was not created`)
  if (!found.locationId) {
    await runSelenaCommand(ctx.container, scope, 'wms.locations.create', {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      warehouseId: found.warehouseId,
      code: DEFAULT_LOCATION_CODE,
      type: 'bin',
      isActive: true,
    })
    found = await findWarehouse(ctx, scope, org.warehouse.code)
  }
  if (!found?.locationId) throw new Error(`[internal] Location ${DEFAULT_LOCATION_CODE} was not created`)
  return { warehouseId: found.warehouseId, locationId: found.locationId }
}

async function findLotId(ctx: SeedRunContext, scope: SelenaScope, lotNumber: string): Promise<string | null> {
  const row = await queryFirst(
    ctx.em,
    'select id from wms_inventory_lots where tenant_id = ? and organization_id = ? and lot_number = ? and deleted_at is null limit 1',
    [scope.tenantId, scope.organizationId, lotNumber],
  )
  return readStringColumn(row, 'id')
}

async function ensureLots(
  ctx: SeedRunContext,
  products: Map<string, SeededProduct>,
  warehouses: Map<SelenaOrgKey, { warehouseId: string; locationId: string }>,
): Promise<void> {
  for (const lot of SELENA_LOTS) {
    for (const balance of lot.balances) {
      const scope = scopeFor(ctx.tenant, balance.orgKey)
      if (await findLotId(ctx, scope, lot.lotNumber)) continue
      const product = products.get(`${balance.orgKey}:${lot.sku}`)
      const warehouse = warehouses.get(balance.orgKey)
      if (!product || !warehouse) throw new Error(`[internal] Missing product/warehouse for lot ${lot.lotNumber}`)
      const created = await runSelenaCommand<Record<string, unknown>, { lotId: string }>(ctx.container, scope, 'wms.lots.create', {
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
        catalogVariantId: product.variantId,
        sku: lot.sku,
        lotNumber: lot.lotNumber,
        batchNumber: lot.lotNumber,
        manufacturedAt: lot.manufacturedAt,
        expiresAt: lot.expiresAt,
        status: 'available',
        metadata: { selenaDemo: true, note: lot.note },
      })
      await runSelenaCommand(ctx.container, scope, 'wms.inventory.receive', {
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
        warehouseId: warehouse.warehouseId,
        locationId: warehouse.locationId,
        catalogVariantId: product.variantId,
        lotId: created.lotId,
        quantity: balance.quantity,
        referenceType: 'po',
        referenceId: randomUUID(),
        performedBy: ctx.tenant.adminUserId,
        receivedAt: lot.manufacturedAt,
        reason: 'Selena demo opening stock',
      })
    }
  }
}

async function findInvoiceId(ctx: SeedRunContext, scope: SelenaScope, invoiceNumber: string): Promise<string | null> {
  const row = await queryFirst(
    ctx.em,
    'select id from sales_invoices where tenant_id = ? and organization_id = ? and invoice_number = ? and deleted_at is null limit 1',
    [scope.tenantId, scope.organizationId, invoiceNumber],
  )
  return readStringColumn(row, 'id')
}

async function findOrderId(ctx: SeedRunContext, scope: SelenaScope, orderNumber: string): Promise<string | null> {
  const row = await queryFirst(
    ctx.em,
    'select id from sales_orders where tenant_id = ? and organization_id = ? and order_number = ? and deleted_at is null limit 1',
    [scope.tenantId, scope.organizationId, orderNumber],
  )
  return readStringColumn(row, 'id')
}

async function linkInvoiceToOrder(ctx: SeedRunContext, scope: SelenaScope, invoiceNumber: string, orderId: string): Promise<void> {
  await ctx.em.getConnection().execute(
    `update sales_invoices set order_id = ?
      where tenant_id = ? and organization_id = ? and invoice_number = ? and deleted_at is null and order_id is null`,
    [orderId, scope.tenantId, scope.organizationId, invoiceNumber],
  )
}

export type InvoiceLineAmounts = {
  sku: string
  name: string
  quantity: number
  lotNumber: string | null
  unitPriceNet: number
  unitPriceGross: number
  totalNet: number
  taxAmount: number
  totalGross: number
}

export function buildInvoiceLineAmounts(invoice: SelenaInvoiceSeed, taxRate: number): InvoiceLineAmounts[] {
  return invoice.lines.map((line) => {
    const product = SELENA_PRODUCTS.find((entry) => entry.sku === line.sku)
    if (!product) throw new Error(`[internal] Unknown Selena SKU ${line.sku}`)
    const totalNet = roundMoney(product.unitPriceNet * line.quantity)
    const taxAmount = roundMoney(totalNet * taxRate / 100)
    return {
      sku: line.sku,
      name: product.title,
      quantity: line.quantity,
      lotNumber: line.lotNumber,
      unitPriceNet: product.unitPriceNet,
      unitPriceGross: roundMoney(product.unitPriceNet * (1 + taxRate / 100)),
      totalNet,
      taxAmount,
      totalGross: roundMoney(totalNet + taxAmount),
    }
  })
}

async function ensureInvoice(
  ctx: SeedRunContext,
  invoice: SelenaInvoiceSeed,
  customerIds: Map<string, string>,
  products: Map<string, SeededProduct>,
): Promise<void> {
  const customer = SELENA_CUSTOMERS.find((entry) => entry.key === invoice.customerKey)
  const customerEntityId = customerIds.get(invoice.customerKey)
  if (!customer || !customerEntityId) throw new Error(`[internal] Unknown customer ${invoice.customerKey}`)
  const scope = scopeFor(ctx.tenant, customer.orgKey)
  if (await findInvoiceId(ctx, scope, invoice.invoiceNumber)) {
    const existingOrderId = await findOrderId(ctx, scope, invoice.orderNumber)
    if (existingOrderId) await linkInvoiceToOrder(ctx, scope, invoice.invoiceNumber, existingOrderId)
    return
  }
  const taxRate = ORG_TAX_RATES[customer.orgKey]
  const lines = buildInvoiceLineAmounts(invoice, taxRate)
  const subtotalNet = roundMoney(lines.reduce((sum, line) => sum + line.totalNet, 0))
  const taxTotal = roundMoney(lines.reduce((sum, line) => sum + line.taxAmount, 0))
  const grandGross = roundMoney(subtotalNet + taxTotal)

  let orderId = await findOrderId(ctx, scope, invoice.orderNumber)
  if (!orderId) {
    const created = await runSelenaCommand<Record<string, unknown>, { orderId: string }>(ctx.container, scope, 'sales.orders.create', {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      orderNumber: invoice.orderNumber,
      customerEntityId,
      customerSnapshot: { displayName: customer.displayName, primaryEmail: customer.primaryEmail },
      currencyCode: SELENA_DEMO_CURRENCY,
      placedAt: invoice.issueDate,
      metadata: { selenaDemo: true, invoiceNumber: invoice.invoiceNumber },
      lines: lines.map((line, index) => {
        const product = products.get(`${customer.orgKey}:${line.sku}`)
        return {
          lineNumber: index + 1,
          kind: 'product',
          productId: product?.productId ?? null,
          productVariantId: product?.variantId ?? null,
          name: line.name,
          currencyCode: SELENA_DEMO_CURRENCY,
          quantity: line.quantity,
          quantityUnit: 'pc',
          unitPriceNet: line.unitPriceNet,
          unitPriceGross: line.unitPriceGross,
          taxRate,
          metadata: { sku: line.sku, lotNumber: line.lotNumber },
        }
      }),
    })
    orderId = created.orderId
  }

  await runSelenaCommand(ctx.container, scope, 'sales.invoices.create', {
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    orderId,
    invoiceNumber: invoice.invoiceNumber,
    issueDate: invoice.issueDate,
    currencyCode: SELENA_DEMO_CURRENCY,
    metadata: { selenaDemo: true, customerKey: invoice.customerKey, customerEntityId },
    lines: lines.map((line, index) => ({
      lineNumber: index + 1,
      kind: 'product',
      name: line.name,
      sku: line.sku,
      description: line.lotNumber ? `Lot ${line.lotNumber}` : undefined,
      quantity: line.quantity,
      quantityUnit: 'pc',
      currencyCode: SELENA_DEMO_CURRENCY,
      unitPriceNet: line.unitPriceNet,
      unitPriceGross: line.unitPriceGross,
      taxRate,
      taxAmount: line.taxAmount,
      totalNetAmount: line.totalNet,
      totalGrossAmount: line.totalGross,
      metadata: { sku: line.sku, lotNumber: line.lotNumber },
    })),
    subtotalNetAmount: subtotalNet,
    subtotalGrossAmount: grandGross,
    taxTotalAmount: taxTotal,
    grandTotalNetAmount: subtotalNet,
    grandTotalGrossAmount: grandGross,
    outstandingAmount: grandGross,
  })
  await linkInvoiceToOrder(ctx, scope, invoice.invoiceNumber, orderId)
}

export async function seedSelenaData(params: {
  em: EntityManager
  container: AppContainer
  tenant: SelenaTenantState
  log: SeedLogger
}): Promise<void> {
  const ctx: SeedRunContext = params
  await ensureCustomFieldDefinitions(ctx)
  ctx.log('Custom field definitions installed')

  let logos = 0
  for (const org of SELENA_ORGS) {
    if (await ensureOrganizationLogo(ctx, org.key)) logos += 1
  }
  ctx.log(`Selena logo set on ${logos} organization(s)`)

  for (const org of SELENA_ORGS) {
    await ensureRejectionReason(ctx, org.key)
    await disableAutoApprove(ctx, org.key)
  }
  ctx.log('Rejection reason "application_error" ensured; warranty claim auto-approve disabled')

  const enabled = await enableSelenaWorkflowCommands(ctx.container, ctx.tenant.tenantId)
  ctx.log(`Workflow-safe commands enabled for the demo tenant (${enabled.length})`)

  const products = new Map<string, SeededProduct>()
  for (const org of SELENA_ORGS) {
    for (const seed of SELENA_PRODUCTS) {
      products.set(`${org.key}:${seed.sku}`, await ensureProduct(ctx, org.key, seed))
    }
  }
  ctx.log(`Products ensured (${SELENA_PRODUCTS.length} per organization)`)

  const customerIds = new Map<string, string>()
  for (const customer of SELENA_CUSTOMERS) {
    customerIds.set(customer.key, await ensureCustomer(ctx, customer))
  }
  ctx.log(`Customers ensured (${SELENA_CUSTOMERS.length})`)

  const warehouses = new Map<SelenaOrgKey, { warehouseId: string; locationId: string }>()
  for (const org of SELENA_ORGS) {
    warehouses.set(org.key, await ensureWarehouse(ctx, org.key))
  }
  await ensureLots(ctx, products, warehouses)
  ctx.log(`Warehouses and lots ensured (${SELENA_LOTS.length} lots)`)

  for (const invoice of SELENA_INVOICES) {
    await ensureInvoice(ctx, invoice, customerIds, products)
  }
  ctx.log(`Orders and invoices ensured (${SELENA_INVOICES.length})`)
}
