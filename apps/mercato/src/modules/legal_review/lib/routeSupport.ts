import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { AwilixContainer } from 'awilix'
import { createRequestContainer } from '@open-mercato/shared/lib/di/container'
import { getAuthFromRequest, type AuthContext } from '@open-mercato/shared/lib/auth/server'
import type { CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { getCommandInterceptorHttpRejection } from '@open-mercato/shared/lib/commands/errors'
import { serializeOperationMetadata } from '@open-mercato/shared/lib/commands/operationMetadata'
import { CrudHttpError, isCrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { getTelemetryRuntime } from '@open-mercato/shared/lib/telemetry/runtime'
import { resolveOrganizationScopeForRequest } from '@open-mercato/core/modules/directory/utils/organizationScope'
import { resolveSingleOrganizationIdOrDeny } from '@open-mercato/core/modules/directory/utils/organizationScopeFilter'
import type { LegalReviewScope } from './release'

const logger = createLogger('legal_review').child({ component: 'routes' })

export type LegalReviewRouteContext = {
  container: AwilixContainer
  auth: NonNullable<AuthContext>
  scope: LegalReviewScope
  commandContext: CommandRuntimeContext
}

/** Resolves auth, the selected organization and a command context for a custom route. */
export async function resolveLegalReviewRouteContext(request: Request): Promise<LegalReviewRouteContext> {
  const container = await createRequestContainer()
  const auth = await getAuthFromRequest(request)
  const { translate } = await resolveTranslations()
  if (!auth || !auth.tenantId) {
    throw new CrudHttpError(401, { error: translate('legal_review.errors.unauthorized', 'Unauthorized') })
  }
  const organizationScope = await resolveOrganizationScopeForRequest({ container, auth, request })
  const organizationId = resolveSingleOrganizationIdOrDeny(organizationScope, auth) ?? auth.orgId ?? null
  if (!organizationId) {
    throw new CrudHttpError(400, {
      error: translate('legal_review.errors.organizationRequired', 'Select an organization first.'),
      code: 'organization_scope_required',
    })
  }
  return {
    container,
    auth,
    scope: { tenantId: auth.tenantId, organizationId },
    commandContext: {
      container,
      auth,
      organizationScope,
      selectedOrganizationId: organizationId,
      organizationIds: organizationScope?.filterIds ?? [organizationId],
      request,
    },
  }
}

export async function readRouteParam(
  context: { params: Promise<Record<string, string>> | Record<string, string> },
  name: string,
): Promise<string | null> {
  const params = await context.params
  const value = params?.[name]
  return typeof value === 'string' && z.string().uuid().safeParse(value).success ? value : null
}

type OperationLogEntry = {
  undoToken?: string | null
  id?: string | null
  commandId?: string | null
  actionLabel?: string | null
  resourceKind?: string | null
  resourceId?: string | null
  createdAt?: Date | null
}

/** Adds the `x-om-operation` header so the backend shell offers Undo. */
export function withOperationMetadata(
  response: NextResponse,
  logEntry: OperationLogEntry | null | undefined,
  fallback: { resourceKind: string; resourceId: string | null },
): NextResponse {
  if (!logEntry?.undoToken || !logEntry.id || !logEntry.commandId) return response
  response.headers.set(
    'x-om-operation',
    serializeOperationMetadata({
      id: logEntry.id,
      undoToken: logEntry.undoToken,
      commandId: logEntry.commandId,
      actionLabel: logEntry.actionLabel ?? null,
      resourceKind: logEntry.resourceKind ?? fallback.resourceKind,
      resourceId: logEntry.resourceId ?? fallback.resourceId,
      executedAt: logEntry.createdAt instanceof Date ? logEntry.createdAt.toISOString() : new Date().toISOString(),
    }),
  )
  return response
}

/** Maps known errors to JSON responses without leaking internals. */
export async function toErrorResponse(error: unknown, code: string): Promise<NextResponse> {
  if (isCrudHttpError(error)) return NextResponse.json(error.body, { status: error.status })
  const rejection = getCommandInterceptorHttpRejection(error)
  if (rejection) return NextResponse.json(rejection.body, { status: rejection.status })
  const { translate } = await resolveTranslations()
  if (error instanceof z.ZodError) {
    return NextResponse.json(
      { error: translate('legal_review.errors.validation', 'Validation failed'), details: error.issues },
      { status: 400 },
    )
  }
  logger.error('legal_review route failed', { err: error, code })
  getTelemetryRuntime()?.reportError(error, { module: 'legal_review', code })
  return NextResponse.json({ error: translate('legal_review.errors.internal', 'Something went wrong') }, { status: 500 })
}
