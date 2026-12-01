import { NextResponse } from 'next/server'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { readJsonSafe } from '@open-mercato/shared/lib/http/readJsonSafe'
import type { z } from 'zod'
import { runGuardedCommand } from './guardedCommandRoute'
import { readRouteId, resolveOutreachRouteContext, toOutreachErrorResponse } from './routeContext'

type RouteParams = { params: Promise<{ id?: string }> | { id?: string } }

export function createIdActionHandler<TInput extends Record<string, unknown>, TResult>(options: {
  commandId: string
  resourceKind: string
  idField: 'id' | 'prospectId'
  notFoundKey: string
  schema: z.ZodType<TInput>
  respond: (result: TResult) => Record<string, unknown>
}) {
  return async function POST(req: Request, routeCtx: RouteParams) {
    try {
      const context = await resolveOutreachRouteContext(req)
      const id = await readRouteId(routeCtx?.params)
      if (!id) throw new CrudHttpError(404, { error: context.translate(options.notFoundKey, 'Not found') })
      const body = (await readJsonSafe<Record<string, unknown>>(req, {})) ?? {}
      const input = options.schema.parse({
        ...body,
        [options.idField]: id,
        tenantId: context.tenantId,
        organizationId: context.organizationId,
      })
      const outcome = await runGuardedCommand<TInput, TResult>(req, context, {
        commandId: options.commandId,
        resourceKind: options.resourceKind,
        resourceId: id,
        operation: 'update',
        input,
        reparse: (payload) =>
          options.schema.parse({ ...payload, [options.idField]: id, tenantId: context.tenantId, organizationId: context.organizationId }),
      })
      if (!outcome.ok) return outcome.response
      return NextResponse.json({ ok: true, ...options.respond(outcome.result) })
    } catch (err) {
      return toOutreachErrorResponse(err, options.commandId)
    }
  }
}
