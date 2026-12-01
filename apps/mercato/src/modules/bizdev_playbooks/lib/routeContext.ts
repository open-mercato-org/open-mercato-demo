import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createRequestContainer } from '@open-mercato/shared/lib/di/container'
import { getAuthFromRequest } from '@open-mercato/shared/lib/auth/server'
import { resolveOrganizationScopeForRequest } from '@open-mercato/core/modules/directory/utils/organizationScope'
import { resolveSingleOrganizationIdOrDeny } from '@open-mercato/core/modules/directory/utils/organizationScopeFilter'
import type { CommandBus, CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { runRouteMutationGuards } from '@open-mercato/shared/lib/crud/route-mutation-guard'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { CrudHttpError, isCrudHttpError, translateCrudErrorBody } from '@open-mercato/shared/lib/crud/errors'
import { getCommandInterceptorHttpRejection } from '@open-mercato/shared/lib/commands/errors'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { reportError } from '@open-mercato/telemetry'
import type { PlaybookScope } from './repository'

const logger = createLogger('bizdev_playbooks').child({ component: 'routes' })

export type PlaybookRouteContext = {
  ctx: CommandRuntimeContext
  scope: PlaybookScope
  userId: string | null
}

export async function resolvePlaybookRouteContext(req: Request): Promise<PlaybookRouteContext> {
  const container = await createRequestContainer()
  const auth = await getAuthFromRequest(req)
  if (!auth || !auth.tenantId) {
    throw new CrudHttpError(401, { error: 'bizdev_playbooks.errors.unauthorized' })
  }
  const organizationScope = await resolveOrganizationScopeForRequest({ container, auth, request: req })
  const organizationId = resolveSingleOrganizationIdOrDeny(organizationScope, auth) ?? null
  if (!organizationId) {
    throw new CrudHttpError(400, { error: 'bizdev_playbooks.errors.organizationRequired' })
  }
  return {
    ctx: {
      container,
      auth,
      organizationScope,
      selectedOrganizationId: organizationId,
      organizationIds: organizationScope?.filterIds ?? (auth.orgId ? [auth.orgId] : null),
      request: req,
    },
    scope: { tenantId: auth.tenantId, organizationId },
    userId: auth.sub ?? null,
  }
}

export async function playbookRouteErrorResponse(err: unknown, operation: string): Promise<Response> {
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
      const path = issue.path.join('.') || '_root'
      if (!fieldErrors[path]) fieldErrors[path] = translate(issue.message, issue.message)
    }
    return NextResponse.json(
      { error: translate('bizdev_playbooks.errors.invalidInput', 'Invalid input'), fieldErrors },
      { status: 400 },
    )
  }
  logger.error('bizdev_playbooks route failed', { operation, err })
  reportError(err, { module: 'bizdev_playbooks', code: 'bizdev_playbooks.route_failed', attributes: { operation } })
  return NextResponse.json({ error: translate('bizdev_playbooks.errors.unexpected', 'Unexpected error') }, { status: 500 })
}

export type PlaybookCommandRouteInput = {
  commandId: string
  input: Record<string, unknown>
  resourceKind: string
  resourceId: string | null
}

export type PlaybookCommandRouteOutcome<TResult> =
  | { ok: true; result: TResult; context: PlaybookRouteContext }
  | { ok: false; response: Response }

export async function executePlaybookCommand<TResult>(
  req: Request,
  options: PlaybookCommandRouteInput,
): Promise<PlaybookCommandRouteOutcome<TResult>> {
  const context = await resolvePlaybookRouteContext(req)
  if (!context.userId) throw new CrudHttpError(401, { error: 'bizdev_playbooks.errors.unauthorized' })
  const guarded = await runRouteMutationGuards({
    container: context.ctx.container,
    req,
    auth: { userId: context.userId, tenantId: context.scope.tenantId, organizationId: context.scope.organizationId },
    input: {
      resourceKind: options.resourceKind,
      resourceId: options.resourceId,
      operation: 'custom',
      mutationPayload: { ...options.input },
    },
  })
  if (!guarded.ok) return { ok: false, response: guarded.response }
  const input = guarded.modifiedPayload ? { ...options.input, ...guarded.modifiedPayload } : options.input
  const commandBus = context.ctx.container.resolve('commandBus') as CommandBus
  const { result } = await commandBus.execute<Record<string, unknown>, TResult>(options.commandId, {
    input,
    ctx: context.ctx,
  })
  await guarded.runAfterSuccess()
  return { ok: true, result, context }
}
