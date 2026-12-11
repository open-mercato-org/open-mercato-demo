import { z } from 'zod'
import type { EntityManager } from '@mikro-orm/postgresql'
import { defineAiTool } from '@open-mercato/ai-assistant/modules/ai_assistant/lib/ai-tool-definition'
import type { AiToolDefinition, McpToolContext } from '@open-mercato/ai-assistant/modules/ai_assistant/lib/types'
import {
  findNordisCustomer,
  findNordisInvoice,
  getNordisLot,
  getNordisProduct,
  getNordisWeather,
  listNordisClaimsForLot,
  loadNordisClaim,
  NORDIS_STATUS_MAPPING,
  type NordisDataScope,
} from './lib/claimData'
import { readLotAlert } from './lib/lotAlerts'
import { buildLotAlertToolView } from './lib/lotAlertData'

export const NORDIS_TOOL_IDS = {
  getClaim: 'nordis_demo.get_claim',
  findCustomer: 'nordis_demo.find_customer',
  findInvoice: 'nordis_demo.find_invoice',
  getProduct: 'nordis_demo.get_product',
  getLot: 'nordis_demo.get_lot',
  getWeather: 'nordis_demo.get_weather',
  listClaimsForLot: 'nordis_demo.list_claims_for_lot',
  listClaimStatuses: 'nordis_demo.list_claim_statuses',
  getLotAlert: 'nordis_demo.get_lot_alert',
} as const

const TOOL_FEATURES = ['nordis_demo.view']

function requireScope(ctx: McpToolContext): NordisDataScope {
  if (!ctx.tenantId || !ctx.organizationId) throw new Error('[internal] Nordis demo tools need a tenant and organization scope')
  return { tenantId: ctx.tenantId, organizationId: ctx.organizationId }
}

function resolveEm(ctx: McpToolContext): EntityManager {
  return ctx.container.resolve<EntityManager>('em').fork()
}

export const getClaimTool = defineAiTool({
  name: NORDIS_TOOL_IDS.getClaim,
  description: 'Read a warranty claim: original e-mail text, sender, claimed lines (SKU, lot, quantity, credit amount) and attachments. Every fact comes with a source.',
  inputSchema: z.object({ claimId: z.string().uuid().describe('Warranty claim id') }),
  requiredFeatures: TOOL_FEATURES,
  isMutation: false,
  handler: async ({ claimId }, ctx) => loadNordisClaim(resolveEm(ctx), requireScope(ctx), claimId),
})

export const findCustomerTool = defineAiTool({
  name: NORDIS_TOOL_IDS.findCustomer,
  description: 'Find a distributor in the CRM by e-mail address (domain match), company name or customer id. Returns segment (standard/strategic), country, city and language.',
  inputSchema: z.object({
    email: z.string().max(320).nullable().optional().describe('Sender e-mail address'),
    name: z.string().max(200).nullable().optional().describe('Company name'),
    customerId: z.string().uuid().nullable().optional().describe('Customer id from the claim'),
  }),
  requiredFeatures: TOOL_FEATURES,
  isMutation: false,
  handler: async (input, ctx) => findNordisCustomer(resolveEm(ctx), requireScope(ctx), input),
})

export const findInvoiceTool = defineAiTool({
  name: NORDIS_TOOL_IDS.findInvoice,
  description: 'Find an invoice by number (optionally for a customer). Returns lines with SKU, quantity, unit price, lot number and the issue date. Source: Dynamics (stub).',
  inputSchema: z.object({
    number: z.string().min(1).max(80).describe('Invoice number, e.g. FV/PT/2611/0193'),
    customerId: z.string().uuid().nullable().optional().describe('Customer id to cross-check'),
  }),
  requiredFeatures: TOOL_FEATURES,
  isMutation: false,
  handler: async ({ number, customerId }, ctx) => findNordisInvoice(resolveEm(ctx), requireScope(ctx), number, customerId ?? null),
})

export const getProductTool = defineAiTool({
  name: NORDIS_TOOL_IDS.getProduct,
  description: 'Read a product by SKU with its application temperature range and the full technical data sheet text (attachment). Source: Pimcore (stub).',
  inputSchema: z.object({ sku: z.string().min(1).max(80).describe('Product SKU, e.g. FOAM-PRO65-S') }),
  requiredFeatures: TOOL_FEATURES,
  isMutation: false,
  handler: async ({ sku }, ctx) => getNordisProduct(resolveEm(ctx), requireScope(ctx), sku),
})

export const getLotTool = defineAiTool({
  name: NORDIS_TOOL_IDS.getLot,
  description: 'Read a production lot: SKU, production and expiry date, status and stock per warehouse.',
  inputSchema: z.object({ lotNumber: z.string().min(1).max(80).describe('Lot number, e.g. L2611-0312') }),
  requiredFeatures: TOOL_FEATURES,
  isMutation: false,
  handler: async ({ lotNumber }, ctx) => getNordisLot(resolveEm(ctx), requireScope(ctx).tenantId, lotNumber),
})

export const getWeatherTool = defineAiTool({
  name: NORDIS_TOOL_IDS.getWeather,
  description: 'Ambient temperature on a given day in a city. Deterministic demo mock (source: weather (mock)), never a live service.',
  inputSchema: z.object({
    city: z.string().min(1).max(120).describe('City of the installation'),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('Installation date, YYYY-MM-DD'),
  }),
  requiredFeatures: TOOL_FEATURES,
  isMutation: false,
  handler: async ({ city, date }) => getNordisWeather(city, date),
})

export const listClaimsForLotTool = defineAiTool({
  name: NORDIS_TOOL_IDS.listClaimsForLot,
  description: 'Other warranty claims on the same lot within the last N days (the current claim is excluded from the count).',
  inputSchema: z.object({
    lotNumber: z.string().min(1).max(80),
    days: z.number().int().min(1).max(365).default(30),
    claimId: z.string().uuid().nullable().optional().describe('Current claim id, excluded from the count'),
  }),
  requiredFeatures: TOOL_FEATURES,
  isMutation: false,
  handler: async ({ lotNumber, days, claimId }, ctx) =>
    listNordisClaimsForLot(resolveEm(ctx), requireScope(ctx).tenantId, lotNumber, days ?? 30, claimId ?? null),
})

export const listClaimStatusesTool = defineAiTool({
  name: NORDIS_TOOL_IDS.listClaimStatuses,
  description: 'The only claim statuses a decision may propose, with how each maps onto the warranty claim lifecycle.',
  inputSchema: z.object({}),
  requiredFeatures: TOOL_FEATURES,
  isMutation: false,
  handler: async () => ({ statuses: NORDIS_STATUS_MAPPING.map((entry) => ({ ...entry })) }),
})

export const getLotAlertTool = defineAiTool({
  name: NORDIS_TOOL_IDS.getLotAlert,
  description: 'Read a lot quality alert: the lot, every linked claim (country, customer, original e-mail, lines) and claim counts per country.',
  inputSchema: z.object({
    lotNumber: z.string().min(1).max(80).describe('Lot number of the alert, e.g. L2611-0457'),
  }),
  requiredFeatures: TOOL_FEATURES,
  isMutation: false,
  handler: async ({ lotNumber }, ctx) => {
    const em = resolveEm(ctx)
    const tenantId = requireScope(ctx).tenantId
    const record = await readLotAlert(em, tenantId, lotNumber)
    if (!record) return { found: false as const }
    return buildLotAlertToolView(em, tenantId, record)
  },
})

export const aiTools: AiToolDefinition[] = [
  getClaimTool,
  findCustomerTool,
  findInvoiceTool,
  getProductTool,
  getLotTool,
  getWeatherTool,
  listClaimsForLotTool,
  listClaimStatusesTool,
  getLotAlertTool,
] as AiToolDefinition[]

export default aiTools
