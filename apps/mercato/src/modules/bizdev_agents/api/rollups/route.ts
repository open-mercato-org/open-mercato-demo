import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { EntityManager } from '@mikro-orm/postgresql'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { rollupQuerySchema } from '../../data/validators'
import { buildRollup } from '../../lib/rollups'
import { resolvePeers } from '../../lib/peers'
import { resolveBizdevRouteContext, toBizdevErrorResponse } from '../../lib/routeContext'
import { bizdevAgentsErrorSchema, bizdevAgentsTag } from '../openapi'

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['bizdev_agents.rollup.view'] },
}

export async function GET(req: Request) {
  try {
    const context = await resolveBizdevRouteContext(req)
    const url = new URL(req.url)
    const query = rollupQuerySchema.parse(Object.fromEntries(url.searchParams.entries()))
    const scope = { tenantId: context.tenantId, organizationId: context.organizationId }
    const em = (context.ctx.container.resolve('em') as EntityManager).fork()
    const items = await buildRollup(em, scope, resolvePeers(context.ctx.container), query.kind)
    return NextResponse.json({ kind: query.kind, items })
  } catch (err) {
    return toBizdevErrorResponse(err, 'bizdev_agents.rollups.read')
  }
}

export const openApi: OpenApiRouteDoc = {
  tag: bizdevAgentsTag,
  summary: 'Manager roll-up',
  methods: {
    GET: {
      summary: 'Pipeline roll-up by owner, strategy or hook',
      description:
        '`kind=owner`: bands, drafts pending / approved / sent and calls booked per owner. `kind=strategy`: prospects per band, the version in use and projects. `kind=hook`: drafts, approvals, replies and calls booked per hook.',
      query: rollupQuerySchema,
      responses: [
        { status: 200, description: 'Roll-up rows', schema: z.object({ kind: z.string(), items: z.array(z.record(z.string(), z.unknown())) }) },
        { status: 400, description: 'Invalid query', schema: bizdevAgentsErrorSchema },
      ],
    },
  },
}
