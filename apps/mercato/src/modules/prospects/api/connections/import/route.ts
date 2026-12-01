import { NextResponse } from 'next/server'
import { z } from 'zod'
import { readJsonSafe } from '@open-mercato/shared/lib/http/readJsonSafe'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { PROSPECT_CONNECTION_RESOURCE_KIND } from '../../../data/constants'
import { connectionsImportSchema } from '../../../data/validators'
import type { ConnectionsImportResult } from '../../../commands/connections'
import {
  resolveProspectsRouteContext,
  runGuardedCommand,
  toProspectsErrorResponse,
  toRecord,
} from '../../../lib/routeContext'
import { actionOpenApi } from '../../openapi'

export const metadata = {
  POST: { requireAuth: true, requireFeatures: ['prospects.connections.import'] },
}

export async function POST(req: Request) {
  try {
    const context = await resolveProspectsRouteContext(req)
    const input = connectionsImportSchema.parse(toRecord(await readJsonSafe(req, {})))
    const outcome = await runGuardedCommand<ConnectionsImportResult>({
      req,
      context,
      commandId: 'prospects.connections.import',
      resourceKind: PROSPECT_CONNECTION_RESOURCE_KIND,
      resourceId: null,
      operation: 'create',
      input,
    })
    if (!outcome.ok) return outcome.response
    return NextResponse.json({ ok: true, ...outcome.result })
  } catch (err) {
    return toProspectsErrorResponse(err, 'prospects.connections.import')
  }
}

export const openApi: OpenApiRouteDoc = actionOpenApi({
  summary: 'Import my LinkedIn connections',
  description:
    'Imports the calling user\'s own LinkedIn connections export (CSV columns First Name, Last Name, URL, Email Address, Company, Position, Connected On). Rows are stored for the caller only with strength `knows`; the email column is ignored and never stored. Over-long values are skipped per row, never truncated.',
  body: connectionsImportSchema,
  response: z.object({
    ok: z.literal(true),
    imported: z.number(),
    updated: z.number(),
    skipped: z.number(),
    matched: z.number(),
    skippedLines: z.array(z.object({ line: z.number(), errors: z.record(z.string(), z.string()) })),
  }),
  errors: [{ status: 422, description: 'Missing header or too many rows' }],
})
