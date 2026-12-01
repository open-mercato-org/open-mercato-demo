import { NextResponse } from 'next/server'
import { z } from 'zod'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { readJsonSafe } from '@open-mercato/shared/lib/http/readJsonSafe'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { companyImportCommitSchema } from '../../../data/validators'
import { takeImportPreview } from '../../../lib/importPreview'
import { startCompanyImport } from '../../../lib/jobs'
import { resolveProspectsRouteContext, toProspectsErrorResponse, toRecord } from '../../../lib/routeContext'
import { actionOpenApi } from '../../openapi'

export const metadata = {
  POST: { requireAuth: true, requireFeatures: ['prospects.import'] },
}

export async function POST(req: Request) {
  try {
    const context = await resolveProspectsRouteContext(req)
    const input = companyImportCommitSchema.parse(toRecord(await readJsonSafe(req, {})))
    const scope = { tenantId: context.tenantId, organizationId: context.organizationId }
    const preview = await takeImportPreview(context.ctx.container, scope, context.userId, input.previewId)
    if (!preview) {
      throw new CrudHttpError(404, {
        error: context.translate('prospects.import.errors.previewExpired', 'The import preview has expired. Upload the file again.'),
        code: 'preview_expired',
      })
    }
    const rows = preview.rows.flatMap((row) =>
      row.status !== 'invalid' && row.record ? [{ line: row.line, record: row.record }] : [],
    )
    if (rows.length === 0) {
      return NextResponse.json({ ok: true, progressJobId: null, queued: 0, skipped: preview.rows.length }, { status: 200 })
    }
    const progressJobId = await startCompanyImport(context.ctx.container, {
      strategyId: preview.strategyId,
      rows,
      scope: { ...scope, userId: context.userId },
    })
    return NextResponse.json(
      { ok: true, progressJobId, queued: rows.length, skipped: preview.rows.length - rows.length },
      { status: 202 },
    )
  } catch (err) {
    return toProspectsErrorResponse(err, 'prospects.import.commit')
  }
}

export const openApi: OpenApiRouteDoc = actionOpenApi({
  summary: 'Commit a company CSV import',
  description:
    'Queues the valid rows of a preview (new and existing) for import into the preview\'s strategy. Each row runs the `prospects.company.add` command in a queue worker tracked by a ProgressJob.',
  body: companyImportCommitSchema,
  response: z.object({
    ok: z.literal(true),
    progressJobId: z.string().uuid().nullable(),
    queued: z.number(),
    skipped: z.number(),
  }),
  errors: [{ status: 404, description: 'preview_expired' }],
})
