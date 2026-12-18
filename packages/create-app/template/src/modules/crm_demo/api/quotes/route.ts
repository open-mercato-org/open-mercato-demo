import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { EntityManager } from '@mikro-orm/postgresql'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { runCrmDemoRoute, crmDemoErrorSchema, type CrmDemoScope } from '../../lib/route'
import { listOrders, toSummary } from '../../lib/orders'
import { quoteDates } from '../../lib/pdf'
import type { OrderCalculation, OrderSummary } from '../../lib/types'

export type CrmDemoSalesQuoteRef = { id: string; quoteNumber: string | null; status: string | null }

export type CrmDemoQuoteListItem = OrderSummary & {
  net: number
  currency: string
  quoteCreatedAt: string | null
  validUntil: string
  validityDays: number
  salesQuote: CrmDemoSalesQuoteRef | null
}

export const metadata = { GET: { requireAuth: true, requireFeatures: ['crm_demo.view'] } }

async function loadSalesQuotes(em: EntityManager, scope: CrmDemoScope, ids: string[]): Promise<Map<string, CrmDemoSalesQuoteRef>> {
  const result = new Map<string, CrmDemoSalesQuoteRef>()
  if (ids.length === 0) return result
  const placeholders = ids.map(() => '?').join(', ')
  try {
    const rows = await em.getConnection().execute(
      `select id, quote_number, status from sales_quotes
        where id in (${placeholders}) and tenant_id = ? and organization_id = ? and deleted_at is null`,
      [...ids, scope.tenantId, scope.organizationId] as never[],
    )
    for (const row of Array.isArray(rows) ? (rows as Array<Record<string, unknown>>) : []) {
      if (typeof row.id !== 'string') continue
      result.set(row.id, {
        id: row.id,
        quoteNumber: typeof row.quote_number === 'string' ? row.quote_number : null,
        status: typeof row.status === 'string' ? row.status : null,
      })
    }
  } catch {
    return result
  }
  return result
}

function sortKey(item: CrmDemoQuoteListItem): number {
  const value = item.quoteCreatedAt ?? item.createdAt
  const parsed = new Date(value).getTime()
  return Number.isFinite(parsed) ? parsed : 0
}

export async function GET(req: Request) {
  return runCrmDemoRoute(req, 'quotes_load_failed', async ({ context }) => {
    const orders = (await listOrders(context.em, context.scope)).filter((order) => order.quoteNumber && order.calculation)
    const quoteIds = Array.from(new Set(orders.map((order) => order.quoteId).filter((id): id is string => Boolean(id))))
    const salesQuotes = await loadSalesQuotes(context.em, context.scope, quoteIds)
    const now = Date.now()
    const items: CrmDemoQuoteListItem[] = orders.map((order) => {
      const summary = toSummary(order, now)
      const calculation = (order.calculation as OrderCalculation | null) ?? null
      const quoteCreatedAt = order.quoteCreatedAt ? new Date(order.quoteCreatedAt).toISOString() : null
      const { validUntil, validityDays } = quoteDates({ quoteCreatedAt, createdAt: summary.createdAt, calculation })
      return {
        ...summary,
        net: calculation?.net ?? summary.quoteTotal ?? 0,
        currency: calculation?.currency ?? 'EUR',
        quoteCreatedAt,
        validUntil: validUntil.toISOString(),
        validityDays,
        salesQuote: summary.quoteId ? salesQuotes.get(summary.quoteId) ?? null : null,
      }
    })
    items.sort((a, b) => sortKey(b) - sortKey(a) || b.orderNumber - a.orderNumber)
    return NextResponse.json({ items, total: items.length })
  })
}

const quoteListItemSchema = z
  .object({
    id: z.string(),
    quoteNumber: z.string().nullable(),
    companyName: z.string(),
    net: z.number(),
    currency: z.string(),
    quoteCreatedAt: z.string().nullable(),
    validUntil: z.string(),
    validityDays: z.number(),
    step: z.string(),
    salesQuote: z.object({ id: z.string(), quoteNumber: z.string().nullable(), status: z.string().nullable() }).nullable(),
  })
  .passthrough()

export const openApi: OpenApiRouteDoc = {
  tag: 'CRM Demo',
  summary: 'Quotes',
  methods: {
    GET: {
      summary: 'List demo orders that have a quote, newest first',
      description: 'Each item is the order card summary plus the quote net total, creation date, validity and the linked sales quote status.',
      responses: [{ status: 200, description: 'OK', schema: z.object({ items: z.array(quoteListItemSchema), total: z.number() }) }],
      errors: [
        { status: 401, description: 'Unauthorized', schema: crmDemoErrorSchema },
        { status: 500, description: 'Unexpected failure', schema: crmDemoErrorSchema },
      ],
    },
  },
}
