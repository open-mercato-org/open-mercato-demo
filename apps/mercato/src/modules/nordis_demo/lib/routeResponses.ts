import { NextResponse } from 'next/server'
import { z } from 'zod'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { isCrudHttpError, translateCrudErrorBody } from '@open-mercato/shared/lib/crud/errors'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { reportError } from '@open-mercato/telemetry'
import { resolveNordisRouteContext, type NordisRouteContext } from './routeContext'

const logger = createLogger('nordis_demo').child({ component: 'api' })

export const nordisErrorSchema = z.object({ error: z.string() })

export type NordisTranslate = (key: string, fallback?: string, params?: Record<string, string | number>) => string

export type NordisRouteHandler = (params: {
  req: Request
  context: NordisRouteContext
  translate: NordisTranslate
}) => Promise<NextResponse>

export async function runNordisRoute(req: Request, errorCode: string, handler: NordisRouteHandler): Promise<NextResponse> {
  const { translate } = await resolveTranslations()
  try {
    const context = await resolveNordisRouteContext(req, translate)
    return await handler({ req, context, translate })
  } catch (err) {
    if (isCrudHttpError(err)) return NextResponse.json(translateCrudErrorBody(err.body, translate), { status: err.status })
    reportError(err, { module: 'nordis_demo', code: `nordis_demo.${errorCode}`, logger })
    return NextResponse.json({ error: translate('nordis_demo.errors.loadFailed', 'Could not load the demo data') }, { status: 500 })
  }
}

export function nordisJsonError(message: string, status: number): NextResponse {
  return NextResponse.json({ error: message }, { status })
}

export async function resolveClaimOrganizationId(context: NordisRouteContext, claimId: string): Promise<string | null> {
  const rows = await context.em.getConnection().execute(
    'select organization_id from warranty_claims where id = ? and tenant_id = ? and deleted_at is null limit 1',
    [claimId, context.tenantId],
  )
  const row = Array.isArray(rows) ? (rows[0] as { organization_id?: unknown } | undefined) : undefined
  const organizationId = typeof row?.organization_id === 'string' ? row.organization_id : null
  if (!organizationId) return null
  if (context.organizationIds && !context.organizationIds.includes(organizationId)) return null
  return organizationId
}
