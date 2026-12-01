import { z } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import {
  createCrudOpenApiFactory,
  createPagedListResponseSchema,
  type CrudOpenApiOptions,
} from '@open-mercato/shared/lib/openapi/crud'

export const outreachTag = 'Outreach'

export const outreachErrorSchema = z
  .object({
    error: z.string(),
    code: z.string().optional(),
    details: z.record(z.string(), z.unknown()).optional(),
    fieldErrors: z.record(z.string(), z.string()).optional(),
  })
  .passthrough()

export const outreachOkSchema = z.object({ ok: z.literal(true) })

const leafTraceSchema = z.object({
  field: z.string(),
  operator: z.string(),
  expected: z.unknown(),
  actual: z.unknown(),
  passed: z.boolean(),
})

const figureSchema = z.object({
  key: z.string(),
  label: z.string().nullable(),
  value: z.string(),
  unit: z.string().nullable(),
})

export const draftListItemSchema = z
  .object({
    id: z.string().uuid(),
    prospectId: z.string().uuid(),
    customerPersonId: z.string().uuid(),
    hookId: z.string().uuid(),
    hookTitle: z.string().nullable(),
    hookMatchReason: z
      .object({ useWhen: z.array(leafTraceSchema), dontUseWhen: z.array(leafTraceSchema), matchedAt: z.string() })
      .nullable(),
    channel: z.string(),
    subject: z.string().nullable(),
    body: z.string(),
    originalBody: z.string().nullable(),
    charCount: z.number(),
    status: z.string(),
    factsUsed: z.array(z.string()),
    figuresUsed: z.array(figureSchema),
    origin: z.string(),
    agentRunId: z.string().nullable(),
    edited: z.boolean(),
    approvedByUserId: z.string().uuid().nullable(),
    approvedAt: z.string().nullable(),
    supersededReason: z.string().nullable(),
    createdAt: z.string().nullable(),
    updatedAt: z.string().nullable(),
  })
  .passthrough()

export const touchListItemSchema = z
  .object({
    id: z.string().uuid(),
    prospectId: z.string().uuid(),
    customerPersonId: z.string().uuid(),
    customerCompanyId: z.string().uuid().nullable(),
    draftId: z.string().uuid().nullable(),
    channel: z.string(),
    action: z.string(),
    outcome: z.string(),
    outcomeAt: z.string().nullable(),
    senderUserId: z.string().uuid(),
    ownerUserId: z.string().uuid().nullable(),
    occurredAt: z.string().nullable(),
    text: z.string().nullable(),
    note: z.string().nullable(),
    followUpDueAt: z.string().nullable(),
    customerInteractionId: z.string().uuid().nullable(),
    updatedAt: z.string().nullable(),
  })
  .passthrough()

export function createOutreachPagedListResponseSchema(itemSchema: z.ZodTypeAny) {
  return createPagedListResponseSchema(itemSchema, { paginationMetaOptional: true })
}

const buildCrudOpenApi = createCrudOpenApiFactory({
  defaultTag: outreachTag,
  defaultCreateResponseSchema: z.object({ id: z.string().uuid() }),
  defaultOkResponseSchema: outreachOkSchema,
  makeListDescription: ({ pluralLower }) =>
    `Returns a paginated collection of ${pluralLower} in the current tenant and organization scope.`,
})

export function createOutreachCrudOpenApi(options: CrudOpenApiOptions): OpenApiRouteDoc {
  return buildCrudOpenApi(options)
}

export function actionRouteOpenApi(options: {
  summary: string
  description: string
  requestSchema?: z.ZodTypeAny
  responseSchema: z.ZodTypeAny
  errors: Array<{ status: number; description: string }>
}): OpenApiRouteDoc {
  return {
    tag: outreachTag,
    summary: options.summary,
    methods: {
      POST: {
        summary: options.summary,
        description: options.description,
        ...(options.requestSchema ? { requestBody: { contentType: 'application/json', schema: options.requestSchema } } : {}),
        responses: [
          { status: 200, description: 'Success', schema: options.responseSchema },
          ...options.errors.map((error) => ({ status: error.status, description: error.description, schema: outreachErrorSchema })),
        ],
      },
    },
  }
}
