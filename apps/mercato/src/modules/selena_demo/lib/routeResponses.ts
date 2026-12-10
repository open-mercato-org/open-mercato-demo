import { NextResponse } from 'next/server'
import { z } from 'zod'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { isCrudHttpError, translateCrudErrorBody } from '@open-mercato/shared/lib/crud/errors'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { reportError } from '@open-mercato/telemetry'
import { resolveSelenaRouteContext, type SelenaRouteContext } from './routeContext'

const logger = createLogger('selena_demo').child({ component: 'api' })

export const selenaErrorSchema = z.object({ error: z.string() })

export type SelenaTranslate = (key: string, fallback?: string, params?: Record<string, string | number>) => string

export type SelenaRouteHandler = (params: {
  req: Request
  context: SelenaRouteContext
  translate: SelenaTranslate
}) => Promise<NextResponse>

export async function runSelenaRoute(req: Request, errorCode: string, handler: SelenaRouteHandler): Promise<NextResponse> {
  const { translate } = await resolveTranslations()
  try {
    const context = await resolveSelenaRouteContext(req, translate)
    return await handler({ req, context, translate })
  } catch (err) {
    if (isCrudHttpError(err)) return NextResponse.json(translateCrudErrorBody(err.body, translate), { status: err.status })
    reportError(err, { module: 'selena_demo', code: `selena_demo.${errorCode}`, logger })
    return NextResponse.json({ error: translate('selena_demo.errors.loadFailed', 'Could not load the demo data') }, { status: 500 })
  }
}

export function selenaJsonError(message: string, status: number): NextResponse {
  return NextResponse.json({ error: message }, { status })
}

export async function resolveClaimOrganizationId(context: SelenaRouteContext, claimId: string): Promise<string | null> {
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
