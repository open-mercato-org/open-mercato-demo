import { NextResponse } from 'next/server'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { selenaClaimListFactsQuerySchema, selenaClaimListFactsResponseSchema } from '../../../data/validators'
import { loadClaimListFacts } from '../../../lib/claimFacts'
import { findClaimIdsWaitingForUser } from '../../../lib/inbox'
import { runSelenaRoute, selenaErrorSchema, selenaJsonError } from '../../../lib/routeResponses'

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['selena_demo.view', 'warranty_claims.claim.view'] },
}

export async function GET(req: Request) {
  return runSelenaRoute(req, 'claim_facts_failed', async ({ context, translate }) => {
    const url = new URL(req.url)
    const query = selenaClaimListFactsQuerySchema.safeParse({ ids: url.searchParams.get('ids') ?? '' })
    if (!query.success) return selenaJsonError(translate('selena_demo.errors.invalidClaimId', 'Invalid claim id'), 400)
    const em = context.em.fork()
    const roles = Array.isArray(context.auth.roles) ? context.auth.roles.filter((role): role is string => typeof role === 'string') : []
    const waiting = await findClaimIdsWaitingForUser(em, context.tenantId, context.userId, roles)
    const items = await loadClaimListFacts({
      em,
      tenantId: context.tenantId,
      organizationIds: context.organizationIds,
      claimIds: query.data.ids,
      waitingClaimIds: waiting,
    })
    return NextResponse.json({ items })
  })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'Selena Demo',
  summary: 'Demo facts for the claim list columns',
  methods: {
    GET: {
      summary: 'Country, lot, current milestone and "waiting for me" for up to 100 claims (ids=uuid1,uuid2)',
      responses: [{ status: 200, description: 'Claim list facts', schema: selenaClaimListFactsResponseSchema }],
      errors: [
        { status: 400, description: 'Invalid claim ids', schema: selenaErrorSchema },
        { status: 401, description: 'Unauthorized', schema: selenaErrorSchema },
      ],
    },
  },
}
