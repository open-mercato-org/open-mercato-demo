import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ANNA_REQUEST, calculateQuote, readPricingBreakdown, validatePricingRules } from '../lib/pricing/calculate'
import { EXAMPLE_SHORT_CSV, exportRulesCsv, parsePricingCsv } from '../lib/pricing/csv'
import { PRICING_PARAMETERS, PRICING_SECTIONS, defaultPricingRules, mergePricingRules } from '../lib/pricing/definitions'

const productionCsv = readFileSync(join(__dirname, 'fixtures', 'production-example.csv'), 'utf8')

describe('crm_demo pricing definitions', () => {
  it('defines 145 parameters in 12 sections', () => {
    expect(PRICING_SECTIONS).toHaveLength(12)
    expect(PRICING_PARAMETERS).toHaveLength(145)
    expect(new Set(PRICING_PARAMETERS.map((parameter) => parameter.key)).size).toBe(145)
  })

  it('stores money in EUR decimals', () => {
    const rules = defaultPricingRules()
    expect(rules['00']).toBe(32)
    expect(rules['21']).toBe(47.5)
    expect(rules.ridge).toBe(18)
    expect(rules.delivery).toBe(180)
    expect(validatePricingRules(rules)).toBeNull()
  })

  it('merges saved rules over defaults and ignores unknown keys', () => {
    const merged = mergePricingRules({ high: 12, unknown: 5, chem: true })
    expect(merged.high).toBe(12)
    expect(merged.chem).toBe(true)
    expect(merged).not.toHaveProperty('unknown')
  })
})

describe('crm_demo calculateQuote', () => {
  it('prices the default Anna request at 8316.00 EUR', () => {
    const result = calculateQuote(ANNA_REQUEST, defaultPricingRules(), 1)
    expect(result.lines).toEqual([
      { label: 'Standing seam steel', qty: 264, unit: 'm²', unitPrice: 30, amount: 7920 },
      { label: 'Matching ridge caps', qty: 12, unit: 'm', unitPrice: 18, amount: 216 },
      { label: 'Delivery to Utrecht', qty: 1, unit: 'trip', unitPrice: 180, amount: 180 },
    ])
    expect(result.net).toBe(8316)
    expect(result.allowancePct).toBe(10)
    expect(result.quantityM2).toBe(264)
    expect(result.validityDays).toBe(14)
    expect(result.hasKit).toBe(false)
    expect(result.currency).toBe('EUR')
    expect(result.rulesVersion).toBe(1)
  })

  it('applies a 12% allowance at or above the pitch threshold', () => {
    const rules = { ...defaultPricingRules(), high: 12 }
    const result = calculateQuote(ANNA_REQUEST, rules, 2)
    expect(result.quantityM2).toBe(269)
    expect(result.allowancePct).toBe(12)
    expect(result.net).toBe(8466)
  })

  it('changes SEAM panel count from 112 to 149 with factory cost and 355 mm cover', () => {
    const factory = { ...defaultPricingRules(), basis: 1 }
    const before = readPricingBreakdown(calculateQuote(ANNA_REQUEST, factory, 1))
    const after = readPricingBreakdown(calculateQuote(ANNA_REQUEST, { ...factory, width0: 355 }, 1))
    expect(before?.materials.panelCount).toBe(112)
    expect(after?.materials.panelCount).toBe(149)
    expect(after?.priceBasis).toBe('factory')
    expect(after?.costing.factoryCost).toBeGreaterThan(0)
  })

  it('raises 310 ml cartridges from 4 to 8 for an 8 mm bead (+38 EUR)', () => {
    const withAdhesives = { ...defaultPricingRules(), chem: true }
    const before = calculateQuote(ANNA_REQUEST, withAdhesives, 1)
    const after = calculateQuote(ANNA_REQUEST, { ...withAdhesives, bead: 1 }, 1)
    expect(readPricingBreakdown(before)?.materials.tubes).toBe(4)
    expect(readPricingBreakdown(after)?.materials.tubes).toBe(8)
    expect(Math.round((after.net - before.net) * 100) / 100).toBe(38)
    expect(after.hasKit).toBe(true)
  })
})

describe('crm_demo pricing CSV', () => {
  it('imports the short example CSV and prices Anna at 8602.00 EUR', () => {
    const base = defaultPricingRules()
    const parsed = parsePricingCsv(EXAMPLE_SHORT_CSV, base)
    expect(parsed.errors).toEqual([])
    expect(parsed.format).toBe('short')
    expect(parsed.changedKeys.sort()).toEqual(['00', '01', '10', '11', '20', '21', 'delivery', 'ridge'].sort())
    expect(calculateQuote(ANNA_REQUEST, parsed.rules!, 2).net).toBe(8602)
  })

  it('imports the production example: 8 lines, 7104.16 EUR, 30 days', () => {
    const parsed = parsePricingCsv(productionCsv, defaultPricingRules())
    expect(parsed.errors).toEqual([])
    expect(parsed.format).toBe('full')
    const result = calculateQuote(ANNA_REQUEST, parsed.rules!, 3)
    expect(result.lines).toHaveLength(8)
    expect(result.net).toBe(7104.16)
    expect(result.validityDays).toBe(30)
  })

  it('exports 145 rows that round-trip through the importer', () => {
    const rules = { ...defaultPricingRules(), high: 12, chem: true, bead: 1, '00': 33.5 }
    const csv = exportRulesCsv(rules)
    const lines = csv.trim().split(/\r\n/)
    expect(lines[0]).toBe('key,parameter,value,unit,options')
    expect(lines).toHaveLength(146)
    expect(lines[1]).toBe('00,Standing seam steel standard,33.50,EUR,')
    const parsed = parsePricingCsv(csv, defaultPricingRules())
    expect(parsed.errors).toEqual([])
    expect(parsed.rules).toEqual(rules)
  })

  it('exports the default rules identically to the prototype production layout', () => {
    const exported = exportRulesCsv(defaultPricingRules()).trim().split(/\r\n/)
    const production = productionCsv.trim().split(/\r?\n/)
    expect(exported.map((line) => line.split(',')[0])).toEqual(production.map((line) => line.split(',')[0]))
  })

  it('reports errors for invalid CSV input', () => {
    expect(parsePricingCsv('foo,bar\n1,2', defaultPricingRules()).errors.length).toBeGreaterThan(0)
    expect(parsePricingCsv('code,standard_eur,volume_eur\nSEAM,34,31\n', defaultPricingRules()).errors).toContain(
      'Include SEAM, TRAP, INSUL, RIDGE and DELIVERY.',
    )
    expect(parsePricingCsv('code,standard_eur,volume_eur\nSEAM,34,31\nTRAP,25,23\nINSUL,52,49\nRIDGE,19,5\nDELIVERY,190,\n', defaultPricingRules()).errors).toContain(
      'Leave volume_eur blank for RIDGE and DELIVERY.',
    )
  })
})
