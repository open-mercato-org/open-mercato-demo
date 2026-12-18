import { z } from 'zod'
import { PRICING_PARAMETERS, isValueInRange, normalizePricingValue, type PricingRules } from './definitions'

const panelSchema = z.union([z.literal(0), z.literal(1), z.literal(2)])

export const pricingRulesInputSchema = z
  .record(z.string(), z.union([z.number(), z.boolean()]))
  .superRefine((value, ctx) => {
    for (const parameter of PRICING_PARAMETERS) {
      if (!(parameter.key in value)) continue
      const normalized = normalizePricingValue(parameter, value[parameter.key])
      if (normalized === undefined || !isValueInRange(parameter, normalized)) {
        ctx.addIssue({ code: 'custom', path: [parameter.key], message: `Invalid value for ${parameter.key}` })
      }
    }
  })

export const pricingQuoteInputSchema = z.object({
  panel: panelSchema.default(0),
  areaM2: z.number().positive().max(1_000_000).optional(),
  pitchDeg: z.number().min(0).max(89).optional(),
  ridgeM: z.number().min(0).max(100_000).optional(),
  city: z.string().trim().max(120).optional(),
})

export const pricingSaveSchema = z.object({ rules: pricingRulesInputSchema })

export const pricingPreviewSchema = z.object({
  rules: pricingRulesInputSchema.optional(),
  input: pricingQuoteInputSchema.partial().optional(),
})

export const pricingImportSchema = z.object({
  csv: z.string().min(1).max(100_000),
  base: pricingRulesInputSchema.optional(),
})

const quoteLineSchema = z.object({
  label: z.string(),
  qty: z.number(),
  unit: z.string(),
  unitPrice: z.number(),
  amount: z.number(),
})

export const pricingCalculationSchema = z.object({
  lines: z.array(quoteLineSchema),
  net: z.number(),
  allowancePct: z.number(),
  quantityM2: z.number(),
  validityDays: z.number(),
  hasKit: z.boolean(),
  currency: z.string(),
  rulesVersion: z.number(),
  breakdown: z.record(z.string(), z.unknown()).optional(),
})

const pricingParameterSchema = z.object({
  key: z.string(),
  label: z.string(),
  unit: z.string(),
  type: z.enum(['number', 'select', 'toggle']),
  options: z.array(z.string()).optional(),
  default: z.union([z.number(), z.boolean()]),
  section: z.string(),
  min: z.number().optional(),
  max: z.number().optional(),
  step: z.number().optional(),
  cash: z.boolean().optional(),
  family: z.number().optional(),
})

export const pricingSettingsResponseSchema = z.object({
  rules: z.record(z.string(), z.union([z.number(), z.boolean()])),
  rulesVersion: z.number(),
  sections: z.array(
    z.object({
      id: z.string(),
      icon: z.string(),
      name: z.string(),
      hint: z.string(),
      toggle: z.string().optional(),
      parameters: z.array(pricingParameterSchema),
    }),
  ),
  defaults: z.record(z.string(), z.union([z.number(), z.boolean()])),
  highlightRule: z.string().nullable(),
})

export const pricingPreviewResponseSchema = z.object({
  calculation: pricingCalculationSchema,
  saved: pricingCalculationSchema,
  error: z.string().nullable(),
})

export const pricingImportResponseSchema = z.object({
  format: z.enum(['full', 'short']).nullable(),
  rules: z.record(z.string(), z.union([z.number(), z.boolean()])).nullable(),
  changedKeys: z.array(z.string()),
  errors: z.array(z.string()),
  before: pricingCalculationSchema.nullable(),
  after: pricingCalculationSchema.nullable(),
})

export function normalizePricingRulesInput(value: Record<string, number | boolean>, base: PricingRules): PricingRules {
  const next: PricingRules = { ...base }
  for (const parameter of PRICING_PARAMETERS) {
    if (!(parameter.key in value)) continue
    const normalized = normalizePricingValue(parameter, value[parameter.key])
    if (normalized !== undefined) next[parameter.key] = normalized
  }
  return next
}
