import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createRequestContainer } from '@open-mercato/shared/lib/di/container'
import { getAuthFromRequest } from '@open-mercato/shared/lib/auth/server'
import { resolveOrganizationScopeForRequest } from '@open-mercato/core/modules/directory/utils/organizationScope'
import { resolveSingleOrganizationIdOrDeny } from '@open-mercato/core/modules/directory/utils/organizationScopeFilter'
import type { CommandBus, CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { CrudHttpError, isCrudHttpError, translateCrudErrorBody } from '@open-mercato/shared/lib/crud/errors'
import { getCommandInterceptorHttpRejection } from '@open-mercato/shared/lib/commands/errors'
import { runRouteMutationGuards } from '@open-mercato/shared/lib/crud/route-mutation-guard'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { getTelemetryRuntime } from '@open-mercato/shared/lib/telemetry/runtime'

const logger = createLogger('prospects').child({ component: 'routes' })

export type ProspectsRouteContext = {
  ctx: CommandRuntimeContext
  tenantId: string
  organizationId: string
  userId: string
  translate: (key: string, fallback?: string) => string
}

export async function resolveProspectsRouteContext(req: Request): Promise<ProspectsRouteContext> {
  const container = await createRequestContainer()
  const auth = await getAuthFromRequest(req)
  const { translate } = await resolveTranslations()
  if (!auth || !auth.tenantId || !auth.sub) {
    throw new CrudHttpError(401, { error: translate('prospects.errors.unauthorized', 'Unauthorized') })
  }
  const scope = await resolveOrganizationScopeForRequest({ container, auth, request: req })
  const organizationId = resolveSingleOrganizationIdOrDeny(scope, auth) ?? null
  if (!organizationId) {
    throw new CrudHttpError(400, {
      error: translate('prospects.errors.organizationRequired', 'Organization context is required'),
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

export function toRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

export async function runGuardedCommand<TResult>(params: {
  req: Request
  context: ProspectsRouteContext
  commandId: string
  resourceKind: string
  resourceId: string | null
  operation: 'create' | 'update' | 'delete' | 'custom'
  input: Record<string, unknown>
}): Promise<{ ok: true; result: TResult } | { ok: false; response: Response }> {
  const { context } = params
  const guarded = await runRouteMutationGuards({
    container: context.ctx.container,
    req: params.req,
    auth: { userId: context.userId, tenantId: context.tenantId, organizationId: context.organizationId },
    input: {
      resourceKind: params.resourceKind,
      resourceId: params.resourceId ?? undefined,
      operation: params.operation,
      mutationPayload: { ...params.input },
    },
  })
  if (!guarded.ok) return { ok: false, response: guarded.response }
  const commandInput = guarded.modifiedPayload ? { ...params.input, ...toRecord(guarded.modifiedPayload) } : params.input
  const commandBus = context.ctx.container.resolve('commandBus') as CommandBus
  const { result } = await commandBus.execute<Record<string, unknown>, TResult>(params.commandId, {
    input: commandInput,
    ctx: context.ctx,
  })
  await guarded.runAfterSuccess()
  return { ok: true, result }
}

export async function toProspectsErrorResponse(err: unknown, label: string): Promise<Response> {
  const { translate } = await resolveTranslations()
  if (isCrudHttpError(err)) {
    return NextResponse.json(translateCrudErrorBody(err.body, translate), { status: err.status })
  }
  const interceptorRejection = getCommandInterceptorHttpRejection(err)
  if (interceptorRejection) {
    return NextResponse.json(interceptorRejection.body, { status: interceptorRejection.status })
  }
  if (err instanceof z.ZodError) {
    const fieldErrors: Record<string, string> = {}
    for (const issue of err.issues) {
      const key = issue.path.join('.')
      if (key && !fieldErrors[key]) fieldErrors[key] = translate(issue.message, issue.message)
    }
    return NextResponse.json(
      { error: translate('prospects.errors.invalidInput', 'Invalid input'), fieldErrors },
      { status: 400 },
    )
  }
  logger.error(`${label} failed`, { err })
  getTelemetryRuntime()?.reportError(err, { module: 'prospects', code: `prospects.${label.replace(/^prospects\./, '')}_failed` })
  return NextResponse.json({ error: translate('prospects.errors.unexpected', 'Something went wrong') }, { status: 500 })
}
