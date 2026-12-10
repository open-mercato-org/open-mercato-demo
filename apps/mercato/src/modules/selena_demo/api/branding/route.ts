import { NextResponse } from 'next/server'
import { z } from 'zod'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { isCrudHttpError, translateCrudErrorBody } from '@open-mercato/shared/lib/crud/errors'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { isSelenaDemoTenant, resolveSelenaRouteContext } from '../../lib/routeContext'

export const metadata = {
  GET: { requireAuth: true },
}

export async function GET(req: Request) {
  const { translate } = await resolveTranslations()
  try {
    const context = await resolveSelenaRouteContext(req, translate)
    const selena = await isSelenaDemoTenant(context.em.fork(), context.tenantId)
    return NextResponse.json({ selena })
  } catch (err) {
    if (isCrudHttpError(err)) return NextResponse.json(translateCrudErrorBody(err.body, translate), { status: err.status })
    return NextResponse.json({ selena: false })
  }
}

export const openApi: OpenApiRouteDoc = {
  tag: 'Selena Demo',
  summary: 'Whether the signed-in tenant uses the Selena brand theme',
  methods: {
    GET: {
      summary: 'Selena brand theme flag for the current tenant',
      responses: [{ status: 200, description: 'Brand flag', schema: z.object({ selena: z.boolean() }) }],
      errors: [{ status: 401, description: 'Unauthorized', schema: z.object({ error: z.string() }) }],
    },
  },
}
