import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createRequestContainer } from '@open-mercato/shared/lib/di/container'
import { getAuthFromRequest } from '@open-mercato/shared/lib/auth/server'
import { resolveOrganizationScopeForRequest } from '@open-mercato/core/modules/directory/utils/organizationScope'
import { resolveSingleOrganizationIdOrDeny } from '@open-mercato/core/modules/directory/utils/organizationScopeFilter'
import type { CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { CrudHttpError, isCrudHttpError, translateCrudErrorBody } from '@open-mercato/shared/lib/crud/errors'
import { getCommandInterceptorHttpRejection } from '@open-mercato/shared/lib/commands/errors'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { getTelemetryRuntime } from '@open-mercato/shared/lib/telemetry/runtime'

const logger = createLogger('outreach').child({ component: 'routes' })

export type OutreachRouteContext = {
  ctx: CommandRuntimeContext
  tenantId: string
  organizationId: string
  userId: string
  translate: (key: string, fallback?: string) => string
}

export async function resolveOutreachRouteContext(req: Request): Promise<OutreachRouteContext> {
  const container = await createRequestContainer()
  const auth = await getAuthFromRequest(req)
  const { translate } = await resolveTranslations()
  if (!auth || !auth.tenantId || !auth.sub) {
    throw new CrudHttpError(401, { error: translate('outreach.errors.unauthorized', 'Unauthorized') })
  }
  const scope = await resolveOrganizationScopeForRequest({ container, auth, request: req })
  const organizationId = resolveSingleOrganizationIdOrDeny(scope, auth) ?? null
  if (!organizationId) {
    throw new CrudHttpError(400, {
      error: translate('outreach.errors.organizationRequired', 'Organization context is required'),
    })
  }
  return {
    ctx: {
      container,
      auth,
      organizationScope: scope,
      selectedOrganizationId: organizationId,
      organizationIds: scope?.filterIds ?? (auth.orgId ? [auth.orgId] : null),
      request: req,
    },
    tenantId: auth.tenantId,
    organizationId,
    userId: auth.sub,
    translate,
  }
}

export async function readRouteId(params: Promise<{ id?: string }> | { id?: string } | undefined): Promise<string | null> {
  const resolved = await params
  const id = typeof resolved?.id === 'string' ? resolved.id.trim() : ''
  return z.string().uuid().safeParse(id).success ? id : null
}

export async function toOutreachErrorResponse(err: unknown, label: string): Promise<Response> {
  const { translate } = await resolveTranslations()
  if (isCrudHttpError(err)) {
    const body = translateCrudErrorBody(err.body, translate)
    const fieldErrors = body.fieldErrors && typeof body.fieldErrors === 'object' ? (body.fieldErrors as Record<string, unknown>) : null
    if (fieldErrors) {
      const translated: Record<string, string> = {}
      for (const [key, value] of Object.entries(fieldErrors)) {
        translated[key] = typeof value === 'string' ? translate(value, value) : String(value)
      }
      return NextResponse.json({ ...body, fieldErrors: translated }, { status: err.status })
    }
    return NextResponse.json(body, { status: err.status })
  }
  const interceptorRejection = getCommandInterceptorHttpRejection(err)
  if (interceptorRejection) {
    return NextResponse.json(interceptorRejection.body, { status: interceptorRejection.status })
  }
  if (err instanceof z.ZodError) {
    return NextResponse.json({ error: translate('outreach.errors.invalidInput', 'Invalid input') }, { status: 400 })
  }
  logger.error(`${label} failed`, { err })
  getTelemetryRuntime()?.reportError(err, { module: 'outreach', code: `${label}_failed` })
  return NextResponse.json({ error: translate('outreach.errors.unexpected', 'Something went wrong') }, { status: 500 })
}
