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

const logger = createLogger('bizdev_agents').child({ component: 'routes' })

export type BizdevRouteContext = {
  ctx: CommandRuntimeContext
  tenantId: string
  organizationId: string
  userId: string
  translate: (key: string, fallback?: string) => string
}

export async function resolveBizdevRouteContext(req: Request): Promise<BizdevRouteContext> {
  const container = await createRequestContainer()
  const auth = await getAuthFromRequest(req)
  const { translate } = await resolveTranslations()
  if (!auth || !auth.tenantId || !auth.sub) {
    throw new CrudHttpError(401, { error: translate('bizdev_agents.errors.unauthorized', 'Unauthorized') })
  }
  const scope = await resolveOrganizationScopeForRequest({ container, auth, request: req })
  const organizationId = resolveSingleOrganizationIdOrDeny(scope, auth) ?? null
  if (!organizationId) {
    throw new CrudHttpError(400, { error: translate('bizdev_agents.errors.organizationRequired', 'Organization context is required') })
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

export type GuardedOutcome<TResult> = { ok: true; result: TResult } | { ok: false; response: Response }

export async function runGuardedCommand<TResult>(
  req: Request,
  context: BizdevRouteContext,
  options: { commandId: string; resourceKind: string; resourceId: string; input: Record<string, unknown> },
): Promise<GuardedOutcome<TResult>> {
  const guarded = await runRouteMutationGuards({
    container: context.ctx.container,
    req,
    auth: { userId: context.userId, tenantId: context.tenantId, organizationId: context.organizationId },
    input: {
      resourceKind: options.resourceKind,
      resourceId: options.resourceId,
      operation: 'custom',
      mutationPayload: { ...options.input },
    },
  })
  if (!guarded.ok) return { ok: false, response: guarded.response }
  const commandBus = context.ctx.container.resolve('commandBus') as CommandBus
  const { result } = await commandBus.execute<Record<string, unknown>, TResult>(options.commandId, { input: options.input, ctx: context.ctx })
  await guarded.runAfterSuccess()
  return { ok: true, result }
}

export async function toBizdevErrorResponse(err: unknown, label: string): Promise<Response> {
  const { translate } = await resolveTranslations()
  if (isCrudHttpError(err)) {
    return NextResponse.json(translateCrudErrorBody(err.body, translate), { status: err.status })
  }
  const interceptorRejection = getCommandInterceptorHttpRejection(err)
  if (interceptorRejection) {
    return NextResponse.json(interceptorRejection.body, { status: interceptorRejection.status })
  }
  if (err instanceof z.ZodError) {
    return NextResponse.json({ error: translate('bizdev_agents.errors.invalidInput', 'Invalid input') }, { status: 400 })
  }
  logger.error(`${label} failed`, { err })
  getTelemetryRuntime()?.reportError(err, { module: 'bizdev_agents', code: `${label}_failed` })
  return NextResponse.json({ error: translate('bizdev_agents.errors.unexpected', 'Something went wrong') }, { status: 500 })
}
