import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { EntityManager } from '@mikro-orm/postgresql'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { readJsonSafe } from '@open-mercato/shared/lib/http/readJsonSafe'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { companyImportPreviewSchema } from '../../../data/validators'
import { parseCompanyCsv } from '../../../lib/csv'
import { markExistingCompanies, storeImportPreview } from '../../../lib/importPreview'
import { resolveProspectsRouteContext, toProspectsErrorResponse, toRecord } from '../../../lib/routeContext'
import { actionOpenApi } from '../../openapi'

export const metadata = {
  POST: { requireAuth: true, requireFeatures: ['prospects.import'] },
}

export async function POST(req: Request) {
  try {
    const context = await resolveProspectsRouteContext(req)
    const input = companyImportPreviewSchema.parse(toRecord(await readJsonSafe(req, {})))
    const parsed = parseCompanyCsv(input.content)
    if (!parsed.ok) {
      const errorKey =
        parsed.error === 'too_many_rows'
          ? 'prospects.import.errors.tooManyRows'
          : parsed.error === 'missing_name_column'
            ? 'prospects.import.errors.missingNameColumn'
            : 'prospects.import.errors.emptyFile'
      throw new CrudHttpError(422, {
        error: context.translate(errorKey, parsed.error),
        code: parsed.error,
        ...(parsed.limit ? { limit: parsed.limit, count: parsed.count } : {}),
      })
    }
    const scope = { tenantId: context.tenantId, organizationId: context.organizationId }
    const em = (context.ctx.container.resolve('em') as EntityManager).fork()
    const rows = await markExistingCompanies(em, scope, parsed.rows)
    const previewId = randomUUID()
    const stored = await storeImportPreview(context.ctx.container, scope, {
      previewId,
      strategyId: input.strategyId,
      userId: context.userId,
      rows,
      createdAt: new Date().toISOString(),
    })
    if (!stored) throw new CrudHttpError(503, { error: context.translate('prospects.import.errors.cacheUnavailable', 'Import preview storage is unavailable') })
    return NextResponse.json({
      previewId,
      strategyId: input.strategyId,
      rows: rows.map((row) => ({
        line: row.line,
        status: row.status,
        ...(row.errors ? { errors: row.errors } : {}),
        ...(row.match ? { match: row.match } : {}),
        record: row.record,
      })),
      counts: {
        new: rows.filter((row) => row.status === 'new').length,
        existing: rows.filter((row) => row.status === 'existing').length,
        invalid: rows.filter((row) => row.status === 'invalid').length,
      },
    })
  } catch (err) {
    return toProspectsErrorResponse(err, 'prospects.import.preview')
  }
}

const previewRowSchema = z.object({
  line: z.number(),
  status: z.enum(['new', 'existing', 'invalid']),
  errors: z.record(z.string(), z.string()).optional(),
  match: z
    .object({ customerCompanyId: z.string().uuid(), displayName: z.string().nullable(), matchedBy: z.enum(['domain', 'name']) })
    .optional(),
  record: z.unknown().nullable(),
})

export const openApi: OpenApiRouteDoc = actionOpenApi({
  summary: 'Preview a company CSV import',
  description:
    'Parses up to 500 rows with the columns name, domain, website, industry, country, headcount, notes and returns a per-row status (new | existing | invalid with field errors). Over-long values are refused per row, never truncated. The preview is held for 30 minutes.',
  body: companyImportPreviewSchema,
  response: z.object({
    previewId: z.string().uuid(),
    strategyId: z.string().uuid(),
    rows: z.array(previewRowSchema),
    counts: z.object({ new: z.number(), existing: z.number(), invalid: z.number() }),
  }),
  errors: [{ status: 422, description: 'too_many_rows, missing_name_column or empty_file' }],
})
