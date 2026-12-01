import { z, type ZodTypeAny } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import {
  createCrudOpenApiFactory,
  createPagedListResponseSchema,
  type CrudOpenApiOptions,
} from '@open-mercato/shared/lib/openapi/crud'

export const bizdevPlaybooksTag = 'BizDev Playbooks'

export const playbookOkSchema = z.object({ ok: z.literal(true) })
export const playbookCreatedSchema = z.object({ id: z.string().uuid() })
export const playbookErrorSchema = z
  .object({ error: z.string(), code: z.string().optional(), fieldErrors: z.record(z.string(), z.string()).optional() })
  .passthrough()

export function createPlaybookPagedListResponseSchema(itemSchema: ZodTypeAny) {
  return createPagedListResponseSchema(itemSchema, { paginationMetaOptional: true })
}

const buildPlaybookCrudOpenApi = createCrudOpenApiFactory({
  defaultTag: bizdevPlaybooksTag,
  defaultCreateResponseSchema: playbookCreatedSchema,
  defaultOkResponseSchema: playbookOkSchema,
  makeListDescription: ({ pluralLower }) =>
    `Returns a paginated collection of ${pluralLower} in the current tenant and organization scope.`,
})

export function createPlaybookCrudOpenApi(options: CrudOpenApiOptions): OpenApiRouteDoc {
  return buildPlaybookCrudOpenApi(options)
}
