import { z } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import {
  createCrudOpenApiFactory,
  createPagedListResponseSchema,
  type CrudOpenApiOptions,
} from '@open-mercato/shared/lib/openapi/crud'

export const deliveryProjectsTag = 'Delivery Projects'

export const deliveryErrorSchema = z
  .object({
    error: z.string(),
    code: z.string().optional(),
    fieldErrors: z.record(z.string(), z.string()).optional(),
  })
  .passthrough()

export const deliveryOkSchema = z.object({ ok: z.literal(true) })
export const deliveryCreatedSchema = z.object({ id: z.string().uuid() })

const progressSchema = z.object({
  total: z.number(),
  done: z.number(),
  skipped: z.number(),
  open: z.number(),
  allClosed: z.boolean(),
})

export const projectListItemSchema = z
  .object({
    id: z.string().uuid(),
    name: z.string(),
    dealId: z.string().uuid().nullable(),
    customerCompanyId: z.string().uuid().nullable(),
    customerCompanyName: z.string().nullable().optional(),
    customerPersonId: z.string().uuid().nullable(),
    customerPersonName: z.string().nullable().optional(),
    ownerUserId: z.string().uuid().nullable(),
    status: z.string(),
    startDate: z.string().nullable(),
    endDate: z.string().nullable(),
    description: z.string().nullable().optional(),
    progress: progressSchema.optional(),
    createdAt: z.string().nullable(),
    updatedAt: z.string().nullable(),
  })
  .passthrough()

export const memberListItemSchema = z
  .object({
    id: z.string().uuid(),
    projectId: z.string().uuid(),
    userId: z.string().uuid(),
    role: z.string(),
    updatedAt: z.string().nullable(),
  })
  .passthrough()

export const milestoneListItemSchema = z
  .object({
    id: z.string().uuid(),
    projectId: z.string().uuid(),
    title: z.string(),
    sequence: z.number(),
    dueDate: z.string().nullable(),
    status: z.string(),
    completedAt: z.string().nullable(),
    completedByUserId: z.string().uuid().nullable(),
    updatedAt: z.string().nullable(),
  })
  .passthrough()

export const templateListItemSchema = z
  .object({
    id: z.string().uuid(),
    name: z.string(),
    isDefault: z.boolean(),
    items: z.array(z.object({ title: z.string(), offsetDays: z.number(), sequence: z.number() })),
    updatedAt: z.string().nullable(),
  })
  .passthrough()

export function createDeliveryPagedListResponseSchema(itemSchema: z.ZodTypeAny) {
  return createPagedListResponseSchema(itemSchema, { paginationMetaOptional: true })
}

const buildCrudOpenApi = createCrudOpenApiFactory({
  defaultTag: deliveryProjectsTag,
  defaultCreateResponseSchema: deliveryCreatedSchema,
  defaultOkResponseSchema: deliveryOkSchema,
  makeListDescription: ({ pluralLower }) =>
    `Returns a paginated collection of ${pluralLower} in the current tenant and organization scope.`,
})

export function createDeliveryCrudOpenApi(options: CrudOpenApiOptions): OpenApiRouteDoc {
  return buildCrudOpenApi(options)
}
