import { NextResponse } from 'next/server'
import { z } from 'zod'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { MILESTONE_RESOURCE_KIND } from '../data/constants'
import { idSchema, type IdInput } from '../data/validators'
import { runGuardedCommand } from './guardedCommandRoute'
import { readRouteId, resolveDeliveryRouteContext, toDeliveryErrorResponse } from './routeContext'
import { deliveryErrorSchema } from '../api/openapi'

type RouteContext = { params: Promise<{ id?: string }> | { id?: string } }

export function createMilestoneTransitionHandler(commandId: 'delivery_projects.milestone.complete' | 'delivery_projects.milestone.reopen') {
  return async function POST(req: Request, routeCtx: RouteContext) {
    try {
      const context = await resolveDeliveryRouteContext(req)
      const id = await readRouteId(routeCtx?.params)
      if (!id) {
        throw new CrudHttpError(404, { error: context.translate('delivery_projects.errors.milestoneNotFound', 'Milestone not found') })
      }
      const outcome = await runGuardedCommand<IdInput, { id: string; status: string }>(req, context, {
        commandId,
        resourceKind: MILESTONE_RESOURCE_KIND,
        resourceId: id,
        operation: 'custom',
        input: { id },
        reparse: (payload) => idSchema.parse({ ...payload, id }),
      })
      if (!outcome.ok) return outcome.response
      return NextResponse.json({ ok: true, id: outcome.result.id, status: outcome.result.status })
    } catch (err) {
      return toDeliveryErrorResponse(err, commandId)
    }
  }
}

export function milestoneTransitionOpenApi(summary: string, description: string): OpenApiRouteDoc {
  return {
    tag: 'Delivery Projects',
    summary,
    methods: {
      POST: {
        summary,
        description,
        responses: [
          {
            status: 200,
            description: 'Milestone status changed',
            schema: z.object({ ok: z.literal(true), id: z.string().uuid(), status: z.string() }),
          },
          { status: 404, description: 'Milestone not found', schema: deliveryErrorSchema },
          { status: 409, description: 'Optimistic lock conflict', schema: deliveryErrorSchema },
        ],
      },
    },
  }
}
