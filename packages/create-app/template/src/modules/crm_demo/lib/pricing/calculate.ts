import { DEFAULT_CURRENCY, PANEL_CODES, PANEL_PRODUCTS, type PanelIndex } from '../constants'
import type { OrderCalculation, QuoteLine } from '../types'
import { PRICING_PARAMETERS, type PricingRules } from './definitions'

export type QuoteInput = {
  panel: PanelIndex
  areaM2: number
  pitchDeg: number
  ridgeM: number
  city?: string | null
}

export type MaterialLine = { label: string; qty: number; unitPrice: number }

export type PricingCosting = {
  costBased: boolean
  tier: boolean
  steelCost: number
  coreCost: number
  finishCost: number
  productionCost: number
  overheadCost: number
  factoryCost: number
  unitCost: number
  price: number
  marginPct: number
  protectedPrice: boolean
  runs: number
  minutes: number
}

export type PricingMaterials = {
  panelCount: number
  coverPerPanelM2: number
  metres: number
  feedKg: number
  panelKg: number
  packs: number
  perPack: number
  trips: number
  rollCount: number
  rollCoverage: number
  tubes: number
  yieldM: number
  bom: MaterialLine[]
}

export type PricingBreakdown = {
  panelCode: string
  panelName: string
  priceBasis: 'factory' | 'volume' | 'standard'
  costing: PricingCosting
  materials: PricingMaterials
  invalidPack: boolean
}

export const ANNA_REQUEST: QuoteInput = { panel: 0, areaM2: 240, pitchDeg: 35, ridgeM: 12, city: 'Utrecht' }

const roundUp = (value: number) => Math.ceil(value - 1e-8)
const toEur = (cents: number) => Math.round(cents) / 100

function toCentRules(rules: PricingRules): Record<string, number> {
  const result: Record<string, number> = {}
  for (const parameter of PRICING_PARAMETERS) {
    const raw = rules[parameter.key] ?? parameter.default
    const numeric = typeof raw === 'boolean' ? (raw ? 1 : 0) : Number(raw)
    result[parameter.key] = parameter.cash ? Math.round(numeric * 100) : numeric
  }
  return result
}

type RawLine = { label: string; qty: number; unit: string; price: number; amount: number }
type RawBomItem = [string, number, number]

function computeQuote(input: QuoteInput, rules: PricingRules) {
  const r = toCentRules(rules)
  const i = input.panel
  const ins = i === 2
  const width = r[`width${i}`] / 1000
  const blank = r[`blank${i}`] / 1000
  const length = r[`length${i}`]
  const height = r[`height${i}`]
  const gauge = r[`gauge${i}`]
  const allowance = Number(((input.pitchDeg >= r.pitch ? r.high : r.low) + r.complex).toFixed(2))
  const surface = input.areaM2 * (1 + allowance / 100)
  const cover = (width * (length - r.lap)) / 1000
  const count = roundUp(surface / cover) + r.spares
  const billed = r.order ? (count * width * length) / 1000 : surface + r.spares * cover
  const quantity = Math.max(r.minArea, roundUp(billed))
  const feedLength = (roundUp((length + r.tail) / r.round) * r.round) / 1000
  const metres = count * feedLength
  const face = metres * blank
  const rawKg = (face * gauge * r.density) / 1000
  const linerKg = ins ? (metres * width * r.liner * r.density) / 1000 : 0
  const coreM3 = ins ? (metres * width * r.thick) / 1000 : 0
  const glueKg = ins ? (metres * width * r.bond) / 1000 : 0
  const panelKg = rawKg + linerKg + glueKg + coreM3 * (r.core ? r.woolDensity : r.pirDensity)
  const feedKg = (rawKg + linerKg) / (1 - r.processLoss / 100)
  const steelCost = Math.round(
    ((rawKg * r.steel + linerKg * r.lining) / (1 - r.processLoss / 100) - (feedKg - rawKg - linerKg) * r.scrap) / 1000,
  )
  const coreCost = Math.round(coreM3 * (1 + r.coreScrap / 100) * (r.core ? r.woolCost : r.pirCost) + glueKg * r.bondCost)
  const runs = roundUp(count / r.run)
  const finishRate = [r.pe, r.pur, r.pvdf][r.finish] ?? r.pe
  const finishCost = Math.round(face * (finishRate + r.film + (r.felt ? r.feltRate : 0)) + runs * r.paint)
  const minutes = runs * (r.setup + r.changeover) + metres / r.speed + (count * r.cycle) / 60
  const productionCost = Math.round((minutes / 60) * (r.machine + r.crew * r.op + r.kw * r.power) + runs * r.qa)
  const factoryCost = Math.round((steelCost + coreCost + finishCost + productionCost) * (1 + r.burden / 100))
  const tier = quantity >= r.volume
  const unitCost = factoryCost / quantity
  const catalogueRate = r[`${i}${tier ? 1 : 0}`]
  const basePrice = r.basis ? (unitCost / (1 - r.margin / 100)) * (tier ? 1 - r.tierRebate / 100 : 1) : catalogueRate
  const adjusted = Math.round(basePrice * (1 - r.discount / 100) * (1 + r.express / 100))
  const floor = r.floor ? roundUp(unitCost / (1 - r.floor / 100)) : 1
  const price = Math.max(floor, adjusted)
  const margin = 100 * (1 - unitCost / price)
  const rows: RawLine[] = []
  const bom: RawBomItem[] = []
  const line = (label: string, qty: number, unit: string, linePrice: number) => {
    if (qty > 0) rows.push({ label, qty, unit, price: linePrice, amount: Math.round(qty * linePrice) })
  }
  const kit = (label: string, items: RawBomItem[]) => {
    const used = items.filter((item) => item[1] > 0)
    const value = used.reduce((sum, [, qty, itemPrice]) => sum + Math.round(qty * itemPrice), 0)
    if (used.length) line(label, 1, 'kit', value)
    bom.push(...used)
  }
  line(PANEL_PRODUCTS[i], quantity, 'm²', price)
  line('Matching ridge caps', input.ridgeM, 'm', r.ridge)
  const trim = (metresRun: number) =>
    metresRun && r.roundTrim ? (roundUp((metresRun * 1000 - r.trimLap) / (r.trimLen - r.trimLap)) * r.trimLen) / 1000 : metresRun
  const extraTrim = Math.max(0, trim(input.ridgeM) - input.ridgeM)
  kit('Edge trims & flashing', [
    ['Ridge stock allowance · m', extraTrim, r.ridge],
    ['Drip edge · m', trim(r.eaves), r.eavesRate],
    ['Barge flashing · m', trim(r.verge), r.vergeRate],
    ['Valley flashing · m', trim(r.valley), r.valleyRate],
    ['Vent strip · m', trim(r.vent), r.ventRate],
  ])
  const rollCoverage = ((r.rollWidth - r.rollLap) / 1000) * (r.rollLength - r.rollEnd / 1000)
  const rollCount = roundUp((input.areaM2 * (1 + r.rollWaste / 100)) / rollCoverage)
  if (r.under) {
    kit('Underlay & membranes', [
      [r.underType ? '3D mat · rolls' : 'Membrane · rolls', rollCount, r.underType ? r.mesh : r.breather],
      ['Barrier · rolls', roundUp(r.vapArea / r.vapYield), r.vapRate],
    ])
  }
  const yieldM = r.cartridge ? (r.bead ? r.foil8 : r.foil5) : r.bead ? r.yield8 : r.yield5
  const tubes = roundUp(r.seals / yieldM)
  if (r.chem) {
    kit('Adhesives & sealing', [
      [`Adhesive · ${r.cartridge ? 600 : 310} ml`, tubes, r.cartridge ? r.foil : r.tube],
      ['Seam tape · rolls', roundUp(r.tape / r.tapeLen), r.tapeRate],
      ['Nail tape · rolls', roundUp(r.nail / r.nailRoll), r.nailRate],
      ['Primer · cans', roundUp(r.primer / r.primerYield), r.primerRate],
    ])
  }
  const reserve = 1 + r.fastWaste / 100
  const screws = roundUp(input.areaM2 * r.screws * reserve)
  if (r.fix) {
    kit('Fasteners & washers', [
      ['Panel screws · boxes', roundUp(screws / r.screwBox), r.screwPrice],
      ['Sliding clips · boxes', roundUp((count * r.clips * reserve) / r.clipBox), r.clipPrice],
      ['Stitch screws · boxes', roundUp((input.ridgeM * r.stitch * reserve) / r.stitchBox), r.stitchPrice],
      ['Washers · packs', roundUp(screws / 100), r.washers],
    ])
  }
  const stackLimit = Math.floor(r.panelPack / (height + (ins ? r.thick : 0)))
  const weightLimit = Math.floor((r.maxPack * count) / panelKg)
  const perPack = Math.max(1, Math.min(r.countPack, stackLimit, weightLimit))
  const packs = roundUp(count / perPack)
  const tripCap = Math.max(1, Math.min(r.stacks, Math.floor(r.capacity / ((perPack * panelKg) / count))))
  const trips = roundUp(packs / tripCap)
  if (r.skid) line('Pallets & wrapping', packs, 'packs', r.skid)
  const freight =
    r.delivery + Math.max(0, r.route - r.freeKm) * r.perKm + (length > r.oversize ? r.longFee : 0) + r.unload
  line(input.city ? `Delivery to ${input.city}` : 'Delivery', trips, trips === 1 ? 'trip' : 'trips', freight)
  return {
    r,
    rows,
    bom,
    total: rows.reduce((sum, row) => sum + row.amount, 0),
    quantity,
    allowance,
    tier,
    count,
    cover,
    metres,
    feedKg,
    panelKg,
    minutes,
    runs,
    steelCost,
    coreCost,
    finishCost,
    productionCost,
    factoryCost,
    unitCost,
    price,
    margin,
    protectedPrice: floor > adjusted,
    invalidPack: weightLimit < 1,
    rollCount,
    rollCoverage,
    tubes,
    yieldM,
    perPack,
    packs,
    trips,
  }
}

export function calculateQuote(input: QuoteInput, rules: PricingRules, rulesVersion: number): OrderCalculation {
  const q = computeQuote(input, rules)
  const lines: QuoteLine[] = q.rows.map((row) => ({
    label: row.label,
    qty: row.qty,
    unit: row.unit,
    unitPrice: toEur(row.price),
    amount: toEur(row.amount),
  }))
  const breakdown: PricingBreakdown = {
    panelCode: PANEL_CODES[input.panel],
    panelName: PANEL_PRODUCTS[input.panel],
    priceBasis: q.r.basis ? 'factory' : q.tier ? 'volume' : 'standard',
    costing: {
      costBased: Boolean(q.r.basis),
      tier: q.tier,
      steelCost: toEur(q.steelCost),
      coreCost: toEur(q.coreCost),
      finishCost: toEur(q.finishCost),
      productionCost: toEur(q.productionCost),
      overheadCost: toEur(q.factoryCost - q.steelCost - q.coreCost - q.finishCost - q.productionCost),
      factoryCost: toEur(q.factoryCost),
      unitCost: toEur(Math.round(q.unitCost)),
      price: toEur(q.price),
      marginPct: Number(q.margin.toFixed(1)),
      protectedPrice: q.protectedPrice,
      runs: q.runs,
      minutes: Number(q.minutes.toFixed(1)),
    },
    materials: {
      panelCount: q.count,
      coverPerPanelM2: Number(q.cover.toFixed(3)),
      metres: Number(q.metres.toFixed(1)),
      feedKg: Number(q.feedKg.toFixed(1)),
      panelKg: Number(q.panelKg.toFixed(1)),
      packs: q.packs,
      perPack: q.perPack,
      trips: q.trips,
      rollCount: q.rollCount,
      rollCoverage: Number(q.rollCoverage.toFixed(3)),
      tubes: q.tubes,
      yieldM: q.yieldM,
      bom: q.bom.map(([label, qty, unitPrice]) => ({ label, qty: Number(qty.toFixed(3)), unitPrice: toEur(unitPrice) })),
    },
    invalidPack: q.invalidPack,
  }
  return {
    lines,
    net: toEur(q.total),
    allowancePct: q.allowance,
    quantityM2: q.quantity,
    validityDays: q.r.validity,
    hasKit: q.bom.length > 0,
    currency: DEFAULT_CURRENCY,
    rulesVersion,
    breakdown: breakdown as unknown as Record<string, unknown>,
  }
}

export function readPricingBreakdown(calculation: OrderCalculation): PricingBreakdown | null {
  const breakdown = calculation.breakdown
  if (!breakdown || typeof breakdown !== 'object' || !('costing' in breakdown) || !('materials' in breakdown)) return null
  return breakdown as unknown as PricingBreakdown
}

const QUOTING_LIMIT_CENTS = 9999999999

export function validatePricingRules(rules: PricingRules, sample: QuoteInput = ANNA_REQUEST): string | null {
  const r = toCentRules(rules)
  for (let index = 0; index < 3; index += 1) {
    const name = PANEL_PRODUCTS[index]
    if (r[`width${index}`] > r[`blank${index}`]) return `${name} · Cover width cannot exceed coil width.`
    if (r[`length${index}`] <= r.lap) return `${name} · End overlap must be shorter than the cut.`
    if (r[`length${index}`] > r[`limit${index}`]) return `${name} · Cut length exceeds the line limit.`
  }
  if (r.rollLap >= r.rollWidth || r.rollEnd >= r.rollLength * 1000) return 'Underlay · The overlaps leave no usable coverage.'
  if (r.trimLap >= r.trimLen) return 'Flashings · Trim overlap must be shorter than the stock.'
  if (r.floor > r.margin && r.basis) return 'Commercial terms · Target margin must meet the minimum margin.'
  if (r.height2 + r.thick > r.panelPack) return 'INSUL · Core plus rib height exceeds the stack limit.'
  if (r.maxPack > r.capacity) return 'Packing · Pack limit exceeds truck payload.'
  for (let index = 0; index < 3; index += 1) {
    const q = computeQuote({ ...sample, panel: index as PanelIndex }, rules)
    if (q.invalidPack) return `${PANEL_CODES[index]} · A panel exceeds the pack weight limit.`
    if (!Number.isFinite(q.total) || q.total > QUOTING_LIMIT_CENTS) {
      return `${PANEL_CODES[index]} · The example exceeds the quoting limit. Check dimensions and rates.`
    }
  }
  return null
}
