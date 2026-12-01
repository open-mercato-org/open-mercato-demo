import { z } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import {
  createCrudOpenApiFactory,
  createPagedListResponseSchema,
  type CrudOpenApiOptions,
} from '@open-mercato/shared/lib/openapi/crud'

export const prospectsTag = 'Prospects'

export const prospectsErrorSchema = z
  .object({
    error: z.string(),
    code: z.string().optional(),
    fieldErrors: z.record(z.string(), z.string()).optional(),
  })
  .passthrough()

export const prospectsOkSchema = z.object({ ok: z.literal(true) }).passthrough()

export function createProspectsPagedListResponseSchema(itemSchema: z.ZodTypeAny) {
  return createPagedListResponseSchema(itemSchema, { paginationMetaOptional: true })
}

const buildCrudOpenApi = createCrudOpenApiFactory({
  defaultTag: prospectsTag,
  defaultOkResponseSchema: prospectsOkSchema,
  makeListDescription: ({ pluralLower }) =>
    `Returns a paginated collection of ${pluralLower} in the current tenant and organization scope.`,
})

export function createProspectsCrudOpenApi(options: CrudOpenApiOptions): OpenApiRouteDoc {
  return buildCrudOpenApi(options)
}

export function actionOpenApi(params: {
  summary: string
  description: string
  method?: 'POST' | 'PUT'
  body: z.ZodTypeAny
  response: z.ZodTypeAny
  errors?: Array<{ status: number; description: string }>
}): OpenApiRouteDoc {
  const method = params.method ?? 'POST'
  return {
    tag: prospectsTag,
    summary: params.summary,
    methods: {
      [method]: {
        summary: params.summary,
        description: params.description,
        requestBody: { contentType: 'application/json', schema: params.body },
        responses: [
          { status: 200, description: 'Success', schema: params.response },
          ...(params.errors ?? []).map((error) => ({ ...error, schema: prospectsErrorSchema })),
        ],
      },
    },
  }
}

export const factItemSchema = z
  .object({
    id: z.string().uuid(),
    customerCompanyId: z.string().uuid(),
    strategyId: z.string().uuid().nullable(),
    key: z.string(),
    value: z.string(),
    sourceUrl: z.string(),
    observedAt: z.string().nullable(),
    confidence: z.number().nullable(),
    status: z.string(),
    origin: z.string(),
    confirmedByUserId: z.string().uuid().nullable(),
    confirmedAt: z.string().nullable(),
    rejectedReason: z.string().nullable(),
    companyName: z.string().nullable().optional(),
    createdAt: z.string().nullable(),
    updatedAt: z.string().nullable(),
  })
  .passthrough()

export const seatItemSchema = z
  .object({
    id: z.string().uuid(),
    customerCompanyId: z.string().uuid(),
    strategyId: z.string().uuid(),
    customerPersonId: z.string().uuid(),
    rank: z.number(),
    role: z.string(),
    seatTitle: z.string(),
    rationale: z.string().nullable(),
    sourceUrl: z.string().nullable(),
    origin: z.string(),
    personName: z.string().nullable().optional(),
    prospectId: z.string().uuid().nullable().optional(),
    updatedAt: z.string().nullable(),
  })
  .passthrough()

export const connectionItemSchema = z
  .object({
    id: z.string().uuid(),
    userId: z.string().uuid(),
    customerPersonId: z.string().uuid().nullable(),
    fullName: z.string().nullable(),
    companyName: z.string().nullable(),
    position: z.string().nullable(),
    profileUrl: z.string().nullable(),
    strength: z.string(),
    source: z.string(),
    connectedOn: z.string().nullable(),
    updatedAt: z.string().nullable(),
  })
  .passthrough()

export const prospectItemSchema = z
  .object({
    id: z.string().uuid(),
    customerPersonId: z.string().uuid(),
    customerCompanyId: z.string().uuid(),
    strategyId: z.string().uuid(),
    strategyVersionId: z.string().uuid().nullable(),
    ownerUserId: z.string().uuid().nullable(),
    operatorUserId: z.string().uuid().nullable(),
    warmthLevel: z.string().nullable(),
    fitScore: z.number().nullable(),
    warmthScore: z.number().nullable(),
    timingScore: z.number().nullable(),
    weightedScore: z.number().nullable(),
    band: z.string().nullable(),
    nextAction: z.string().nullable(),
    introUserId: z.string().uuid().nullable(),
    breakdown: z.unknown().nullable(),
    outreachState: z.string(),
    scoredAt: z.string().nullable(),
    updatedAt: z.string().nullable(),
  })
  .passthrough()

export const profileItemSchema = z
  .object({
    id: z.string().uuid(),
    customerCompanyId: z.string().uuid(),
    strategyId: z.string().uuid(),
    source: z.string(),
    discoveryReason: z.string().nullable(),
    agentRunId: z.string().nullable(),
    researchStatus: z.string(),
    companyName: z.string().nullable().optional(),
    domain: z.string().nullable().optional(),
    createdAt: z.string().nullable(),
    updatedAt: z.string().nullable(),
  })
  .passthrough()
