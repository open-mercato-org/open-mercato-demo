import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { EntityManager } from '@mikro-orm/postgresql'
import type { AwilixContainer } from 'awilix'
import { createRequestContainer } from '@open-mercato/shared/lib/di/container'
import { getAuthFromRequest, type AuthContext } from '@open-mercato/shared/lib/auth/server'
import { resolveOrganizationScopeForRequest } from '@open-mercato/core/modules/directory/utils/organizationScope'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { CrudHttpError, isCrudHttpError, translateCrudErrorBody } from '@open-mercato/shared/lib/crud/errors'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { reportError } from '@open-mercato/telemetry'

const logger = createLogger('crm_demo').child({ component: 'api' })

export const crmDemoErrorSchema = z.object({ error: z.string() })

export type CrmDemoScope = { tenantId: string; organizationId: string }

export type CrmDemoRouteContext = {
  container: AwilixContainer
  em: EntityManager
  auth: NonNullable<AuthContext>
  userId: string
  scope: CrmDemoScope
}

export type CrmDemoTranslate = (key: string, fallback?: string, params?: Record<string, string | number>) => string

export async function resolveCrmDemoRouteContext(req: Request, translate: CrmDemoTranslate): Promise<CrmDemoRouteContext> {
  const auth = await getAuthFromRequest(req)
  if (!auth || !auth.tenantId || !auth.sub) {
    throw new CrudHttpError(401, { error: translate('crm_demo.errors.unauthorized', 'Unauthorized') })
  }
  const container = await createRequestContainer()
  const orgScope = await resolveOrganizationScopeForRequest({ container, auth, request: req })
  const organizationId = orgScope?.selectedId ?? auth.orgId ?? orgScope?.allowedIds?.[0] ?? null
  if (!organizationId) {
    throw new CrudHttpError(400, { error: translate('crm_demo.errors.organizationRequired', 'Select an organization to run the demo.') })
  }
  return {
    container,
    em: (container.resolve('em') as EntityManager).fork(),
    auth,
    userId: auth.sub,
    scope: { tenantId: auth.tenantId, organizationId },
  }
}

export type CrmDemoRouteHandler = (params: { req: Request; context: CrmDemoRouteContext; translate: CrmDemoTranslate }) => Promise<Response>

export async function runCrmDemoRoute(req: Request, errorCode: string, handler: CrmDemoRouteHandler): Promise<Response> {
  const { translate } = await resolveTranslations()
  try {
    const context = await resolveCrmDemoRouteContext(req, translate)
    return await handler({ req, context, translate })
  } catch (err) {
    if (isCrudHttpError(err)) return NextResponse.json(translateCrudErrorBody(err.body, translate), { status: err.status })
    reportError(err, { module: 'crm_demo', code: `crm_demo.${errorCode}`, logger })
    return NextResponse.json({ error: translate('crm_demo.errors.failed', 'The demo request failed.') }, { status: 500 })
  }
}

export async function readJsonBody<T>(req: Request, schema: z.ZodType<T>, translate: CrmDemoTranslate): Promise<T> {
  let raw: unknown = {}
  try {
    raw = await req.json()
  } catch {
    raw = {}
  }
  const parsed = schema.safeParse(raw)
  if (!parsed.success) {
    throw new CrudHttpError(400, { error: translate('crm_demo.errors.invalidInput', 'Invalid input.') })
  }
  return parsed.data
}

export function notFound(translate: CrmDemoTranslate): never {
  throw new CrudHttpError(404, { error: translate('crm_demo.errors.notFound', 'Not found.') })
}
