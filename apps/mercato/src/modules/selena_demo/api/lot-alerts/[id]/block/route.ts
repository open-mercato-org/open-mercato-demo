import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { CommandBus, CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { isCrudHttpError, translateCrudErrorBody } from '@open-mercato/shared/lib/crud/errors'
import { getCommandInterceptorHttpRejection } from '@open-mercato/shared/lib/commands/errors'
import { runRouteMutationGuards } from '@open-mercato/shared/lib/crud/route-mutation-guard'
import { readJsonSafe } from '@open-mercato/shared/lib/http/readJsonSafe'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { reportError } from '@open-mercato/telemetry'
import { lotAlertBlockNowResultSchema } from '../../../../data/validators'
import { findLotAlertById, resolveLotAlertOrganizationId } from '../../../../lib/lotAlerts'
import { resolveSelenaRouteContext } from '../../../../lib/routeContext'

const logger = createLogger('selena_demo').child({ component: 'lot-alert-block' })

type RouteContext = { params: Promise<{ id?: string }> }

export const metadata = {
  POST: { requireAuth: true, requireFeatures: ['selena_demo.claims.process', 'wms.manage_inventory'] },
}

const alertIdSchema = z.string().uuid()

const blockBodySchema = z.object({
  reason: z.string().trim().max(500).optional(),
})

export async function POST(req: Request, routeCtx: RouteContext) {
  const { translate } = await resolveTranslations()
  try {
    const params = await routeCtx.params
    const alertId = alertIdSchema.safeParse(params.id)
    if (!alertId.success) {
      return NextResponse.json({ error: translate('selena_demo.errors.invalidAlertId', 'Invalid alert id') }, { status: 400 })
    }
    const body = blockBodySchema.safeParse(await readJsonSafe(req, {}))
    if (!body.success) {
      return NextResponse.json({ error: translate('selena_demo.errors.invalidBlockRequest', 'Invalid lot block request') }, { status: 400 })
    }
    const context = await resolveSelenaRouteContext(req, translate)
    const em = context.em.fork()
    const alert = await findLotAlertById(em, context.tenantId, alertId.data)
    if (!alert) {
      return NextResponse.json({ error: translate('selena_demo.errors.alertNotFound', 'Lot alert not found') }, { status: 404 })
    }
    const organizationId = await resolveLotAlertOrganizationId(em, context.tenantId)
    if (!organizationId) {
      return NextResponse.json({ error: translate('selena_demo.errors.organizationRequired', 'Select an organization') }, { status: 400 })
    }
    if (context.allowedOrganizationIds && !context.allowedOrganizationIds.includes(organizationId)) {
      return NextResponse.json({ error: translate('selena_demo.errors.alertNotFound', 'Lot alert not found') }, { status: 404 })
    }
    const guarded = await runRouteMutationGuards({
      container: context.container,
      req,
      auth: { userId: context.userId, tenantId: context.tenantId, organizationId },
      input: {
        resourceKind: 'selena_demo.lot_alert',
        resourceId: alertId.data,
        operation: 'custom',
        mutationPayload: { alertId: alertId.data, reason: body.data.reason ?? null },
      },
    })
    if (!guarded.ok) return guarded.response
    const commandCtx: CommandRuntimeContext = {
      container: context.container,
      auth: context.auth as CommandRuntimeContext['auth'],
      organizationScope: null,
      selectedOrganizationId: organizationId,
      organizationIds: [organizationId],
      request: req,
    }
    const commandBus = context.container.resolve<CommandBus>('commandBus')
    const { result } = await commandBus.execute<Record<string, unknown>, z.infer<typeof lotAlertBlockNowResultSchema>>(
      'selena_demo.lot_alert.block_now',
      { input: { alertId: alertId.data, ...(body.data.reason ? { reason: body.data.reason } : {}) }, ctx: commandCtx },
    )
    await guarded.runAfterSuccess()
    return NextResponse.json(result)
  } catch (err) {
    if (isCrudHttpError(err)) return NextResponse.json(translateCrudErrorBody(err.body, translate), { status: err.status })
    const interceptorRejection = getCommandInterceptorHttpRejection(err)
    if (interceptorRejection) return NextResponse.json(interceptorRejection.body, { status: interceptorRejection.status })
    reportError(err, { module: 'selena_demo', code: 'selena_demo.lot_alert_block_failed', logger })
    return NextResponse.json({ error: translate('selena_demo.errors.lotBlockFailed', 'Could not put the lot on hold') }, { status: 500 })
  }
}

const errorSchema = z.object({ error: z.string() })

export const openApi: OpenApiRouteDoc = {
  tag: 'Selena Demo',
  summary: 'Put the lot of a quality alert on hold right away',
  methods: {
    POST: {
      summary: 'Hold the alert lot in every warehouse before the QA decision. Lots already on hold are left as they are.',
      requestBody: { contentType: 'application/json', schema: blockBodySchema },
      responses: [{ status: 200, description: 'Lots put on hold', schema: lotAlertBlockNowResultSchema }],
      errors: [
        { status: 400, description: 'Invalid alert id or body', schema: errorSchema },
        { status: 401, description: 'Unauthorized', schema: errorSchema },
        { status: 404, description: 'Alert not found', schema: errorSchema },
      ],
    },
  },
}
