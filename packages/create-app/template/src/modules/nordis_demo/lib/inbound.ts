import { createHash } from 'node:crypto'
import type { EntityManager } from '@mikro-orm/postgresql'
import type { AwilixContainer } from 'awilix'
import type { DataEngine } from '@open-mercato/shared/lib/data/engine'
import { createAttachmentFromBuffer } from '@open-mercato/core/modules/attachments/lib/createFromBuffer'
import { NORDIS_DEMO_CURRENCY, NORDIS_INTAKE_REF_PREFIX } from './constants'
import { queryFirst, readStringColumn } from './db'
import { runNordisCommand, type NordisScope } from './commandContext'
import { getNordisClaimFixture } from './fixtures'
import { findNordisCustomerScopeByEmail } from './claimData'
import { findNordisProduct } from '../seed/products'
import { emitNordisDemoEvent } from '../events'
import type {
  NordisClaimFixture,
  NordisInboundEmailInput,
  NordisInboundEmailResponse,
} from '../data/validators'

export const NORDIS_CLAIM_ENTITY_ID = 'warranty_claims:warranty_claim'

const PLACEHOLDER_JPEG_BASE64 = [
  '/9j/4AAQSkZJRgABAQAASABIAAD/4QBMRXhpZgAATU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAA6ABAAMAAAABAAEAAKACAAQA',
  'AAABAAAACKADAAQAAAABAAAACAAAAAD/7QA4UGhvdG9zaG9wIDMuMAA4QklNBAQAAAAAAAA4QklNBCUAAAAAABDUHYzZjwCyBOmA',
  'CZjs+EJ+/8AAEQgACAAIAwEiAAIRAQMRAf/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQE',
  'AAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldY',
  'WVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk',
  '5ebn6Onq8fLz9PX29/j5+v/EAB8BAAMBAQEBAQEBAQEAAAAAAAABAgMEBQYHCAkKC//EALURAAIBAgQEAwQHBQQEAAECdwABAgMR',
  'BAUhMQYSQVEHYXETIjKBCBRCkaGxwQkjM1LwFWJy0QoWJDThJfEXGBkaJicoKSo1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdo',
  'aWpzdHV2d3h5eoKDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uLj5OXm5+jp6vLz',
  '9PX29/j5+v/bAEMAAgICAgICAwICAwUDAwMFBgUFBQUGCAYGBgYGCAoICAgICAgKCgoKCgoKCgwMDAwMDA4ODg4ODw8PDw8PDw8P',
  'D//bAEMBAgICBAQEBwQEBxALCQsQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEP/dAAQA',
  'Af/aAAwDAQACEQMRAD8A/SCiiigD/9k=',
].join('')

export type InboundMessage = {
  externalRef: string
  fromEmail: string
  fromName: string | null
  subject: string
  body: string
  language: string | null
  attachments: ReadonlyArray<{ fileName: string; mimeType: string }>
  product: NordisClaimFixture['product'] | null
}

export type ExistingClaim = { claimId: string; claimNumber: string | null; status: string | null }

export function fixtureToInboundMessage(fixture: NordisClaimFixture): InboundMessage {
  return {
    externalRef: fixture.id,
    fromEmail: fixture.from.email,
    fromName: fixture.from.name,
    subject: fixture.subject,
    body: fixture.body,
    language: fixture.language,
    attachments: fixture.attachments,
    product: fixture.product,
  }
}

export function buildFreeFormExternalRef(fromEmail: string, subject: string, body: string): string {
  const digest = createHash('sha256').update(`${fromEmail.toLowerCase()}\n${subject}\n${body}`).digest('hex')
  return `email:${digest.slice(0, 24)}`
}

export function resolveInboundMessage(input: NordisInboundEmailInput): InboundMessage {
  if ('fixtureId' in input) return fixtureToInboundMessage(getNordisClaimFixture(input.fixtureId))
  return {
    externalRef: buildFreeFormExternalRef(input.from, input.subject, input.body),
    fromEmail: input.from,
    fromName: input.fromName ?? null,
    subject: input.subject,
    body: input.body,
    language: input.language ?? null,
    attachments: input.attachments ?? [],
    product: null,
  }
}

export function buildClaimHeadline(message: InboundMessage): string {
  return message.subject.trim().slice(0, 300)
}

export function buildClaimNotes(message: InboundMessage): string {
  const header = [
    `From: ${message.fromName ? `${message.fromName} <${message.fromEmail}>` : message.fromEmail}`,
    `Subject: ${message.subject}`,
    message.language ? `Language: ${message.language}` : null,
  ].filter((line): line is string => Boolean(line))
  return `${header.join('\n')}\n\n${message.body}`.slice(0, 8000)
}

export async function findClaimByExternalRef(em: EntityManager, tenantId: string, externalRef: string): Promise<ExistingClaim | null> {
  const row = await queryFirst(
    em,
    'select id, claim_number, status from warranty_claims where tenant_id = ? and external_ref = ? and deleted_at is null order by created_at asc limit 1',
    [tenantId, externalRef],
  )
  const claimId = readStringColumn(row, 'id')
  if (!claimId) return null
  return { claimId, claimNumber: readStringColumn(row, 'claim_number'), status: readStringColumn(row, 'status') }
}

async function findInvoiceContext(
  em: EntityManager,
  scope: NordisScope,
  invoiceNumber: string,
): Promise<{ orderId: string | null; issueDate: string | null } | null> {
  const row = await queryFirst(
    em,
    'select order_id, issue_date from sales_invoices where tenant_id = ? and organization_id = ? and invoice_number = ? and deleted_at is null limit 1',
    [scope.tenantId, scope.organizationId, invoiceNumber],
  )
  if (!row) return null
  return { orderId: readStringColumn(row, 'order_id'), issueDate: readStringColumn(row, 'issue_date') }
}

async function findProductRefs(
  em: EntityManager,
  scope: NordisScope,
  sku: string,
  orderId: string | null,
): Promise<{ productId: string | null; variantId: string | null; orderLineId: string | null }> {
  const product = await queryFirst(
    em,
    `select p.id as product_id, v.id as variant_id
       from catalog_products p
       left join catalog_product_variants v on v.product_id = p.id and v.sku = ? and v.deleted_at is null
      where p.tenant_id = ? and p.organization_id = ? and p.sku = ? and p.deleted_at is null
      limit 1`,
    [sku, scope.tenantId, scope.organizationId, sku],
  )
  const productId = readStringColumn(product, 'product_id')
  const variantId = readStringColumn(product, 'variant_id')
  let orderLineId: string | null = null
  if (orderId && variantId) {
    const line = await queryFirst(
      em,
      'select id from sales_order_lines where order_id = ? and tenant_id = ? and product_variant_id = ? and deleted_at is null limit 1',
      [orderId, scope.tenantId, variantId],
    )
    orderLineId = readStringColumn(line, 'id')
  }
  return { productId, variantId, orderLineId }
}

async function attachPlaceholders(
  em: EntityManager,
  container: AwilixContainer,
  scope: NordisScope,
  claimId: string,
  attachments: InboundMessage['attachments'],
): Promise<void> {
  if (attachments.length === 0) return
  const dataEngine = container.resolve<DataEngine>('dataEngine')
  for (const attachment of attachments) {
    const isImage = attachment.mimeType.startsWith('image/')
    const buffer = isImage
      ? Buffer.from(PLACEHOLDER_JPEG_BASE64, 'base64')
      : Buffer.from(`Placeholder attachment for the Nordis demo: ${attachment.fileName}\n`, 'utf8')
    await createAttachmentFromBuffer({
      em: em.fork(),
      dataEngine,
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      entityId: NORDIS_CLAIM_ENTITY_ID,
      recordId: claimId,
      fileName: attachment.fileName,
      mimeType: isImage ? 'image/jpeg' : 'text/plain',
      buffer,
    })
  }
}

function isUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const code = (error as { code?: unknown }).code
  if (code === '23505') return true
  const name = (error as { name?: unknown }).name
  return name === 'UniqueConstraintViolationException'
}

export async function receiveNordisInboundEmail(params: {
  em: EntityManager
  container: AwilixContainer
  tenantId: string
  fallbackOrganizationId: string | null
  input: NordisInboundEmailInput
  processWaitMs?: number
}): Promise<NordisInboundEmailResponse> {
  const { em, container, tenantId } = params
  const message = resolveInboundMessage(params.input)

  const existing = await findClaimByExternalRef(em, tenantId, message.externalRef)
  if (existing) {
    const processInstanceId = await findClaimProcessInstanceId(em, tenantId, existing.claimId)
    return { claimId: existing.claimId, claimNumber: existing.claimNumber, created: false, processInstanceId }
  }

  const customer = await findNordisCustomerScopeByEmail(em, tenantId, message.fromEmail)
  const organizationId = customer?.organizationId ?? params.fallbackOrganizationId
  if (!organizationId) throw new Error('[internal] Nordis inbound email needs an organization (customer not found and no organization selected)')
  const scope: NordisScope = { tenantId, organizationId }

  const lines: Array<Record<string, unknown>> = []
  let orderId: string | null = null
  if (message.product) {
    const invoice = message.product.invoiceNumber
      ? await findInvoiceContext(em, scope, message.product.invoiceNumber)
      : null
    orderId = invoice?.orderId ?? null
    const refs = await findProductRefs(em, scope, message.product.sku, orderId)
    const catalogProduct = findNordisProduct(message.product.sku)
    const creditAmount = catalogProduct ? Math.round(catalogProduct.unitPriceNet * message.product.quantity * 100) / 100 : null
    lines.push({
      lineNo: 1,
      productId: refs.productId,
      variantId: refs.variantId,
      orderLineId: refs.orderLineId,
      sku: message.product.sku,
      productName: catalogProduct?.title ?? message.product.sku,
      lotNumber: message.product.lotNumber,
      purchaseDate: invoice?.issueDate ?? null,
      faultDescription: message.subject,
      qtyClaimed: message.product.quantity,
      ...(creditAmount !== null ? { creditAmount } : {}),
    })
  }

  let claimId: string
  try {
    const created = await runNordisCommand<Record<string, unknown>, { claimId: string }>(container, scope, 'warranty_claims.claim.create', {
      tenantId,
      organizationId,
      claimType: 'warranty',
      channel: 'api',
      priority: 'normal',
      customerId: customer?.customerId ?? null,
      customerName: message.fromName ?? message.fromEmail,
      contactEmail: message.fromEmail,
      externalRef: message.externalRef,
      intakeMessageRef: `${NORDIS_INTAKE_REF_PREFIX}${message.externalRef}`,
      orderId,
      reasonCode: 'warranty-defect',
      currencyCode: NORDIS_DEMO_CURRENCY,
      notes: buildClaimHeadline(message),
      ...(lines.length > 0 ? { lines } : {}),
    })
    claimId = created.claimId
  } catch (error) {
    if (isUniqueViolation(error)) {
      const winner = await findClaimByExternalRef(em, tenantId, message.externalRef)
      if (winner) return { claimId: winner.claimId, claimNumber: winner.claimNumber, created: false, processInstanceId: null }
    }
    throw error
  }

  await runNordisCommand(container, scope, 'warranty_claims.claim.comment', { claimId, body: buildClaimNotes(message), visibility: 'internal' })
  await attachPlaceholders(em, container, scope, claimId, message.attachments)
  await runNordisCommand(container, scope, 'warranty_claims.claim.submit', { id: claimId, tenantId, organizationId })

  const claim = await findClaimByExternalRef(em, tenantId, message.externalRef)
  await emitNordisDemoEvent(
    'nordis_demo.inbox.sent',
    { externalRef: message.externalRef, claimId, tenantId, organizationId },
    { tenantId, organizationId },
  )
  const processInstanceId = await waitForClaimProcessInstance(em, tenantId, claimId, params.processWaitMs ?? NORDIS_PROCESS_WAIT_MS)
  return { claimId, claimNumber: claim?.claimNumber ?? null, created: true, processInstanceId }
}

export const NORDIS_PROCESS_WAIT_MS = 4000

const PROCESS_POLL_INTERVAL_MS = 250

export async function findClaimProcessInstanceId(em: EntityManager, tenantId: string, claimId: string): Promise<string | null> {
  const row = await queryFirst(
    em,
    `select p.id from workflow_instances w
       join process_instances p on p.workflow_instance_id = w.id and p.tenant_id = w.tenant_id
      where w.tenant_id = ? and w.context ->> 'claimId' = ? and w.deleted_at is null and p.deleted_at is null
      order by p.opened_at desc limit 1`,
    [tenantId, claimId],
  )
  return readStringColumn(row, 'id')
}

export async function waitForClaimProcessInstance(
  em: EntityManager,
  tenantId: string,
  claimId: string,
  waitMs: number,
): Promise<string | null> {
  const deadline = Date.now() + Math.max(0, waitMs)
  for (;;) {
    const found = await findClaimProcessInstanceId(em.fork(), tenantId, claimId)
    if (found || Date.now() >= deadline) return found
    await new Promise((resolve) => setTimeout(resolve, PROCESS_POLL_INTERVAL_MS))
  }
}
