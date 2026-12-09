import { z } from 'zod'

export const SELENA_FIXTURE_IDS = ['PT-1', 'PL-1', 'RO-1', 'PL-2', 'PT-2'] as const

export const selenaFixtureIdSchema = z.enum(SELENA_FIXTURE_IDS)

export type SelenaFixtureId = z.infer<typeof selenaFixtureIdSchema>

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

export const selenaClaimFixtureSchema = z.object({
  id: selenaFixtureIdSchema,
  act: z.number().int().min(1).max(3),
  country: z.string().regex(/^[A-Z]{2}$/),
  language: z.string().min(2).max(8),
  customerKey: z.string().min(1),
  from: z.object({ name: z.string().min(1), email: z.string().email() }),
  receivedAt: z.string().datetime(),
  subject: z.string().min(1).max(300),
  body: z.string().min(1).max(7000),
  attachments: z.array(z.object({
    fileName: z.string().min(1),
    mimeType: z.string().min(1),
    description: z.string().min(1),
  })),
  product: z.object({
    sku: z.string().min(1),
    lotNumber: z.string().min(1).nullable(),
    invoiceNumber: z.string().min(1).nullable(),
    quantity: z.number().int().positive(),
  }),
  expected: z.object({
    installationCity: z.string().min(1),
    installationDate: isoDate,
    ambientTempC: z.number(),
    outcome: z.string().min(1),
  }),
})

export type SelenaClaimFixture = z.infer<typeof selenaClaimFixtureSchema>

export const selenaWeatherEntrySchema = z.object({
  city: z.string().min(1),
  country: z.string().regex(/^[A-Z]{2}$/),
  date: isoDate,
  tempC: z.number(),
  minC: z.number(),
  maxC: z.number(),
  conditions: z.string().min(1),
})

export const selenaWeatherFixtureSchema = z.object({
  source: z.string().min(1),
  entries: z.array(selenaWeatherEntrySchema),
})

export type SelenaWeatherEntry = z.infer<typeof selenaWeatherEntrySchema>

export const selenaInboundFreeFormSchema = z.object({
  from: z.string().trim().email(),
  fromName: z.string().trim().min(1).max(200).optional(),
  subject: z.string().trim().min(1).max(300),
  body: z.string().trim().min(1).max(7000),
  language: z.string().trim().min(2).max(8).optional(),
  attachments: z.array(z.object({
    fileName: z.string().trim().min(1).max(255),
    mimeType: z.string().trim().min(1).max(120),
  })).max(10).optional(),
})

export const selenaInboundEmailSchema = z.union([
  z.object({ fixtureId: selenaFixtureIdSchema }).strict(),
  selenaInboundFreeFormSchema.strict(),
])

export type SelenaInboundEmailInput = z.infer<typeof selenaInboundEmailSchema>

export const selenaInboundEmailResponseSchema = z.object({
  claimId: z.string().uuid(),
  claimNumber: z.string().nullable(),
  created: z.boolean(),
  processInstanceId: z.string().uuid().nullable(),
})

export type SelenaInboundEmailResponse = z.infer<typeof selenaInboundEmailResponseSchema>

export const SELENA_INBOX_STATUSES = ['not_sent', 'in_progress', 'waiting_for_me', 'closed'] as const

export const selenaInboxStatusSchema = z.enum(SELENA_INBOX_STATUSES)

export type SelenaInboxStatus = z.infer<typeof selenaInboxStatusSchema>

export const selenaInboxItemSchema = z.object({
  fixtureId: selenaFixtureIdSchema,
  act: z.number().int(),
  country: z.string(),
  language: z.string(),
  customerName: z.string(),
  fromName: z.string(),
  fromEmail: z.string(),
  subject: z.string(),
  preview: z.string(),
  receivedAt: z.string(),
  status: selenaInboxStatusSchema,
  claimId: z.string().uuid().nullable(),
  claimNumber: z.string().nullable(),
  claimStatus: z.string().nullable(),
})

export type SelenaInboxItem = z.infer<typeof selenaInboxItemSchema>

export const selenaInboxResponseSchema = z.object({
  items: z.array(selenaInboxItemSchema),
})
