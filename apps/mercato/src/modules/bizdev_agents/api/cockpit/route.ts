import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { EntityManager } from '@mikro-orm/postgresql'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { cockpitQuerySchema } from '../../data/validators'
import { loadCockpit } from '../../lib/cockpit'
import { resolveBizdevRouteContext, toBizdevErrorResponse } from '../../lib/routeContext'
import { bizdevAgentsErrorSchema, bizdevAgentsTag } from '../openapi'

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['bizdev_agents.history.view', 'prospects.view'] },
}

export async function GET(req: Request) {
  try {
    const context = await resolveBizdevRouteContext(req)
    const url = new URL(req.url)
    const query = cockpitQuerySchema.parse(Object.fromEntries(url.searchParams.entries()))
    const scope = { tenantId: context.tenantId, organizationId: context.organizationId }
    const em = (context.ctx.container.resolve('em') as EntityManager).fork()
    const data = await loadCockpit(em, scope, context.userId, query.strategyId ?? null)
    return NextResponse.json(data)
  } catch (err) {
    return toBizdevErrorResponse(err, 'bizdev_agents.cockpit.read')
  }
}

const nullableString = z.string().nullable()

const cockpitResponseSchema = z.object({
  strategies: z.array(
    z.object({
      id: z.string().uuid(),
      name: z.string(),
      versionId: z.string().uuid(),
      versionNumber: z.number(),
      publishedAt: nullableString,
      segment: z.string(),
      industries: z.array(z.string()),
      geographies: z.array(z.string()),
      seatTitles: z.array(z.string()),
      hotThreshold: z.number(),
      warmThreshold: z.number(),
      sizeMin: z.number().nullable(),
      sizeMax: z.number().nullable(),
    }),
  ),
  strategyId: z.string().uuid().nullable(),
  companies: z.array(
    z.object({
      profileId: z.string().uuid(),
      customerCompanyId: z.string().uuid(),
      name: nullableString,
      domain: nullableString,
      researchStatus: z.string(),
      source: z.string(),
      discoveryReason: nullableString,
      createdAt: nullableString,
      updatedAt: nullableString,
    }),
  ),
  prospects: z.array(
    z.object({
      id: z.string().uuid(),
      customerCompanyId: z.string().uuid(),
      customerPersonId: z.string().uuid(),
      personName: nullableString,
      seatTitle: nullableString,
      seatRole: nullableString,
      score: z.number().nullable(),
      band: nullableString,
      outreachState: z.string(),
      draftStatus: nullableString,
      touches: z.number(),
      updatedAt: nullableString,
    }),
  ),
  drafts: z.array(
    z.object({
      id: z.string().uuid(),
      prospectId: z.string().uuid(),
      customerCompanyId: nullableString,
      personName: nullableString,
      companyName: nullableString,
      channel: z.string(),
      subject: nullableString,
      body: z.string(),
      hookTitle: nullableString,
      ownerName: nullableString,
      viewerMayApprove: z.boolean(),
      createdAt: nullableString,
      updatedAt: nullableString,
    }),
  ),
  runs: z.array(
    z.object({
      id: z.string().uuid(),
      subjectKind: z.string(),
      subjectId: z.string().uuid(),
      subjectName: nullableString,
      customerCompanyId: nullableString,
      prospectId: nullableString,
      lastProcess: z.string(),
      lastStep: z.string(),
      status: z.string(),
      errorMessage: nullableString,
      agentRunId: nullableString,
      workflowInstanceId: nullableString,
      startedAt: nullableString,
      finishedAt: nullableString,
      updatedAt: nullableString,
    }),
  ),
  projects: z.array(z.object({ id: z.string().uuid(), name: z.string(), customerCompanyId: nullableString })),
})

export const openApi: OpenApiRouteDoc = {
  tag: bizdevAgentsTag,
  summary: 'BizDev cockpit',
  methods: {
    GET: {
      summary: 'One-screen pipeline snapshot for a published strategy',
      description:
        'Read-only aggregate for the BizDev cockpit: published strategies, the companies of the selected strategy (defaults to the most recently published) with research status, their prospects with score, band, draft and touch state, drafts awaiting approval, recent agent runs and delivery projects. Scoped to the caller tenant and organization.',
      query: cockpitQuerySchema,
      responses: [
        { status: 200, description: 'Cockpit snapshot', schema: cockpitResponseSchema },
        { status: 400, description: 'Invalid query', schema: bizdevAgentsErrorSchema },
      ],
    },
  },
}
