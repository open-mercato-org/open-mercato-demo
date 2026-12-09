import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { User } from '@open-mercato/core/modules/auth/data/entities'
import { OPERATOR_REQUIRED_FEATURES, PROSPECTS_FEATURES } from '../../data/constants'
import { userHasFeatures } from '../../lib/access'
import { resolveProspectsRouteContext, toProspectsErrorResponse } from '../../lib/routeContext'
import { prospectsTag } from '../openapi'

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['prospects.view'] },
}

const TEAM_LIMIT = 200
const IDS_LIMIT = 100

const idsQuerySchema = z.array(z.string().uuid()).max(IDS_LIMIT)

function parseIdsParam(req: Request): string[] | null {
  const raw = new URL(req.url).searchParams.get('ids')
  if (raw === null) return null
  const ids = Array.from(new Set(raw.split(',').map((value) => value.trim()).filter((value) => value.length > 0)))
  const parsed = idsQuerySchema.safeParse(ids)
  return parsed.success ? parsed.data : []
}

export async function GET(req: Request) {
  try {
    const context = await resolveProspectsRouteContext(req)
    const scope = { tenantId: context.tenantId, organizationId: context.organizationId }
    const em = (context.ctx.container.resolve('em') as EntityManager).fork()
    const ids = parseIdsParam(req)
    if (ids !== null) {
      if (ids.length === 0) return NextResponse.json({ items: [] })
      const matched = await findWithDecryption(
        em,
        User,
        { id: { $in: ids }, tenantId: scope.tenantId, deletedAt: null } as FilterQuery<User>,
        { limit: IDS_LIMIT },
        scope,
      )
      return NextResponse.json({
        items: matched.map((user) => ({ id: user.id, name: user.name ?? null, email: user.email ?? null, isOperator: false })),
      })
    }
    const users = await findWithDecryption(
      em,
      User,
      { tenantId: scope.tenantId, deletedAt: null, kind: 'human' } as FilterQuery<User>,
      { limit: TEAM_LIMIT, orderBy: { createdAt: 'asc' } },
      scope,
    )
    const items: Array<{ id: string; name: string | null; email: string | null; isOperator: boolean }> = []
    for (const user of users) {
      const canView = await userHasFeatures(context.ctx.container, user.id, [PROSPECTS_FEATURES.view], scope)
      if (!canView) continue
      const isOperator = await userHasFeatures(context.ctx.container, user.id, OPERATOR_REQUIRED_FEATURES, scope)
      items.push({ id: user.id, name: user.name ?? null, email: user.email ?? null, isOperator })
    }
    return NextResponse.json({ items })
  } catch (err) {
    return toProspectsErrorResponse(err, 'prospects.team')
  }
}

export const openApi: OpenApiRouteDoc = {
  tag: prospectsTag,
  summary: 'BizDev team members',
  methods: {
    GET: {
      summary: 'List team members who can work prospects',
      description:
        'Human users of the tenant holding `prospects.view` in the current organization, with a flag for operator eligibility. Pass `ids` (comma-separated user ids, max 100) to resolve display labels for specific tenant users instead; `isOperator` is always false in that mode.',
      query: z.object({ ids: z.string().optional() }),
      responses: [
        {
          status: 200,
          description: 'Team members',
          schema: z.object({
            items: z.array(
              z.object({ id: z.string().uuid(), name: z.string().nullable(), email: z.string().nullable(), isOperator: z.boolean() }),
            ),
          }),
        },
      ],
    },
  },
}
