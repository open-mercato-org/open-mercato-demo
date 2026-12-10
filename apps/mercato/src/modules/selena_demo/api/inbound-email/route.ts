import { NextResponse } from 'next/server'
import { z } from 'zod'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { isCrudHttpError, translateCrudErrorBody } from '@open-mercato/shared/lib/crud/errors'
import { getCommandInterceptorHttpRejection } from '@open-mercato/shared/lib/commands/errors'
import { readJsonSafe } from '@open-mercato/shared/lib/http/readJsonSafe'
import { runRouteMutationGuards } from '@open-mercato/shared/lib/crud/route-mutation-guard'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { reportError } from '@open-mercato/telemetry'
import {
  selenaInboundEmailResponseSchema,
  selenaInboundEmailSchema,
} from '../../data/validators'
import { receiveSelenaInboundEmail } from '../../lib/inbound'
import { requireSelenaDemoTenant, resolveSelenaRouteContext } from '../../lib/routeContext'

const logger = createLogger('selena_demo').child({ component: 'inbound-email' })

export const metadata = {
  POST: { requireAuth: true, requireFeatures: ['selena_demo.inbox.send'] },
}

export async function POST(req: Request) {
  const { translate } = await resolveTranslations()
  try {
    const context = await resolveSelenaRouteContext(req, translate)
    await requireSelenaDemoTenant(context, translate)
    const input = selenaInboundEmailSchema.parse(await readJsonSafe(req, {}))
    const guarded = await runRouteMutationGuards({
      container: context.container,
      req,
      auth: {
        userId: context.userId,
        tenantId: context.tenantId,
        organizationId: context.selectedOrganizationId ?? context.auth.orgId ?? '',
      },
      input: {
        resourceKind: 'selena_demo.inbound_email',
        resourceId: 'fixtureId' in input ? input.fixtureId : input.from,
        operation: 'custom',
        mutationPayload: { ...input },
      },
    })
    if (!guarded.ok) return guarded.response
    const result = await receiveSelenaInboundEmail({
      em: context.em,
      container: context.container,
      tenantId: context.tenantId,
      fallbackOrganizationId: context.selectedOrganizationId,
      input,
    })
    await guarded.runAfterSuccess()
    return NextResponse.json(result, { status: result.created ? 201 : 200 })
  } catch (err) {
    if (isCrudHttpError(err)) return NextResponse.json(translateCrudErrorBody(err.body, translate), { status: err.status })
    const interceptorRejection = getCommandInterceptorHttpRejection(err)
    if (interceptorRejection) return NextResponse.json(interceptorRejection.body, { status: interceptorRejection.status })
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: translate('selena_demo.errors.invalidInput', 'Invalid input') }, { status: 400 })
    }
    reportError(err, { module: 'selena_demo', code: 'selena_demo.inbound_failed', logger })
    return NextResponse.json({ error: translate('selena_demo.errors.inboundFailed', 'Could not create the claim from this email') }, { status: 500 })
  }
}

export const openApi: OpenApiRouteDoc = {
  tag: 'Selena Demo',
  summary: 'Simulate an inbound claim email',
  methods: {
    POST: {
      summary: 'Create and submit a warranty claim from a demo fixture or a free-form email',
      description: 'Idempotent per fixture id (claim external reference). A free-form email is keyed by a hash of sender, subject and body.',
      requestBody: { contentType: 'application/json', schema: selenaInboundEmailSchema },
      responses: [
        { status: 201, description: 'Claim created and submitted', schema: selenaInboundEmailResponseSchema },
        { status: 200, description: 'Claim already existed for this email', schema: selenaInboundEmailResponseSchema },
      ],
      errors: [
        { status: 400, description: 'Invalid input', schema: z.object({ error: z.string() }) },
        { status: 401, description: 'Unauthorized', schema: z.object({ error: z.string() }) },
        { status: 409, description: 'Not signed in to the Selena Demo tenant', schema: z.object({ error: z.string(), code: z.string() }) },
      ],
    },
  },
}
