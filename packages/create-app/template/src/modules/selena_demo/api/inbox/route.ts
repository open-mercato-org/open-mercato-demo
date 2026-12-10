import { NextResponse } from 'next/server'
import { z } from 'zod'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { isCrudHttpError, translateCrudErrorBody } from '@open-mercato/shared/lib/crud/errors'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { reportError } from '@open-mercato/telemetry'
import { selenaInboxResponseSchema } from '../../data/validators'
import { findClaimIdsWaitingForUser, findClaimIdsWithOpenTasks, listSelenaInbox } from '../../lib/inbox'
import { isSelenaDemoTenant, resolveSelenaRouteContext } from '../../lib/routeContext'

const logger = createLogger('selena_demo').child({ component: 'inbox' })

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['selena_demo.view'] },
}

export async function GET(req: Request) {
  const { translate } = await resolveTranslations()
  try {
    const context = await resolveSelenaRouteContext(req, translate)
    const demoTenant = await isSelenaDemoTenant(context.em, context.tenantId)
    if (!demoTenant) return NextResponse.json({ items: [], demoTenant })
    const roles = Array.isArray(context.auth.roles) ? context.auth.roles.filter((role): role is string => typeof role === 'string') : []
    const waiting = await findClaimIdsWaitingForUser(context.em, context.tenantId, context.userId, roles)
    const openTasks = await findClaimIdsWithOpenTasks(context.em, context.tenantId)
    const items = await listSelenaInbox(context.em, context.tenantId, waiting, openTasks)
    return NextResponse.json({ items, demoTenant })
  } catch (err) {
    if (isCrudHttpError(err)) return NextResponse.json(translateCrudErrorBody(err.body, translate), { status: err.status })
    reportError(err, { module: 'selena_demo', code: 'selena_demo.inbox_failed', logger })
    return NextResponse.json({ error: translate('selena_demo.errors.inboxFailed', 'Could not load the demo inbox') }, { status: 500 })
  }
}

export const openApi: OpenApiRouteDoc = {
  tag: 'Selena Demo',
  summary: 'Demo claim inbox',
  methods: {
    GET: {
      summary: 'List demo claim emails with the status derived from their claims',
      responses: [{ status: 200, description: 'Inbox items', schema: selenaInboxResponseSchema }],
      errors: [{ status: 401, description: 'Unauthorized', schema: z.object({ error: z.string() }) }],
    },
  },
}
