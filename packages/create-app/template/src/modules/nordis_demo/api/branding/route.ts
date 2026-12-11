import { NextResponse } from 'next/server'
import { z } from 'zod'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { isCrudHttpError, translateCrudErrorBody } from '@open-mercato/shared/lib/crud/errors'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { isNordisDemoTenant, resolveNordisRouteContext } from '../../lib/routeContext'

export const metadata = {
  GET: { requireAuth: true },
}

export async function GET(req: Request) {
  const { translate } = await resolveTranslations()
  try {
    const context = await resolveNordisRouteContext(req, translate)
    const nordis = await isNordisDemoTenant(context.em.fork(), context.tenantId)
    return NextResponse.json({ nordis })
  } catch (err) {
    if (isCrudHttpError(err)) return NextResponse.json(translateCrudErrorBody(err.body, translate), { status: err.status })
    return NextResponse.json({ nordis: false })
  }
}

export const openApi: OpenApiRouteDoc = {
  tag: 'Nordis Demo',
  summary: 'Whether the signed-in tenant uses the Nordis brand theme',
  methods: {
    GET: {
      summary: 'Nordis brand theme flag for the current tenant',
      responses: [{ status: 200, description: 'Brand flag', schema: z.object({ nordis: z.boolean() }) }],
      errors: [{ status: 401, description: 'Unauthorized', schema: z.object({ error: z.string() }) }],
    },
  },
}
