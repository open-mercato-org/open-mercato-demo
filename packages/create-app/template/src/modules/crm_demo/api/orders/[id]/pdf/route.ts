import { z } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { parseBooleanToken } from '@open-mercato/shared/lib/boolean'
import { runCrmDemoRoute, crmDemoErrorSchema, notFound } from '../../../../lib/route'
import { orderIdSchema } from '../../../../data/validators'
import { findOrder, toDetail } from '../../../../lib/orders'
import { QUOTE_SELLER, renderQuotePdf } from '../../../../lib/pdf'

type RouteContext = { params: Promise<{ id?: string }> }

async function readOrderId(ctx: RouteContext): Promise<string | null> {
  const params = await ctx.params
  const parsed = orderIdSchema.safeParse(params.id)
  return parsed.success ? parsed.data : null
}

export const metadata = { GET: { requireAuth: true, requireFeatures: ['crm_demo.view'] } }

export async function GET(req: Request, ctx: RouteContext) {
  return runCrmDemoRoute(req, 'quote_pdf_failed', async ({ context, translate }) => {
    const id = await readOrderId(ctx)
    const order = id ? await findOrder(context.em, context.scope, id) : null
    if (!order) notFound(translate)
    const detail = toDetail(order)
    if (!detail.calculation || !detail.quoteNumber) notFound(translate)
    const bytes = await renderQuotePdf(detail, { brandName: QUOTE_SELLER.name })
    const fileName = `${detail.quoteNumber.replace(/[^A-Za-z0-9_-]/g, '') || 'quote'}.pdf`
    const download = parseBooleanToken(new URL(req.url).searchParams.get('download')) === true
    return new Response(Buffer.from(bytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${fileName}"`,
        'Content-Length': String(bytes.byteLength),
        'Cache-Control': 'no-store',
      },
    })
  })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'CRM Demo',
  summary: 'Quote PDF',
  methods: {
    GET: {
      summary: 'Render the quote of an order as a PDF',
      description: 'Returns the quote document (lines, net total, validity) rendered on demand. Pass `download=1` to receive it as an attachment.',
      query: z.object({ download: z.string().optional() }),
      responses: [{ status: 200, description: 'PDF document', mediaType: 'application/pdf', schema: z.string() }],
      errors: [
        { status: 401, description: 'Unauthorized', schema: crmDemoErrorSchema },
        { status: 404, description: 'Order not found or not priced yet', schema: crmDemoErrorSchema },
        { status: 500, description: 'Unexpected failure', schema: crmDemoErrorSchema },
      ],
    },
  },
}
