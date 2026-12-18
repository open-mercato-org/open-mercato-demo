import { PANEL_CODES, PANEL_PRODUCTS } from '../constants'

export type PricingParameterType = 'number' | 'select' | 'toggle'

export type PricingRuleValue = number | boolean

export type PricingRules = Record<string, PricingRuleValue>

export type PricingParameter = {
  key: string
  label: string
  unit: string
  type: PricingParameterType
  options?: string[]
  default: PricingRuleValue
  section: string
  min?: number
  max?: number
  step?: number
  cash?: boolean
  family?: 0 | 1 | 2
}

export type PricingSection = {
  id: string
  icon: string
  name: string
  hint: string
  toggle?: string
  parameters: PricingParameter[]
}

type ParameterSeed = Omit<PricingParameter, 'section'>

const num = (key: string, label: string, value: number, unit: string, min = 0, max = 10000, step = 1): ParameterSeed => ({
  key,
  label,
  unit,
  type: 'number',
  default: value,
  min,
  max,
  step,
})

const eur = (key: string, label: string, value: number, unit = '', min = 0): ParameterSeed => ({
  ...num(key, label, value, unit, min, 99999.99, 0.01),
  cash: true,
})

const pct = (key: string, label: string, value: number, max = 100): ParameterSeed => num(key, label, value, '%', 0, max, 0.1)

const choose = (key: string, label: string, value: number, options: string[]): ParameterSeed => ({
  key,
  label,
  unit: '',
  type: 'select',
  options,
  default: value,
})

const flag = (key: string, label: string, value = false): ParameterSeed => ({
  key,
  label,
  unit: '',
  type: 'toggle',
  default: value,
})

const PROFILES: ReadonlyArray<readonly [number, number, number, number, number, number]> = [
  [475, 570, 32, 0.5, 5000, 10000],
  [1035, 1250, 35, 0.6, 6000, 12000],
  [1000, 1200, 35, 0.5, 6000, 13500],
]

const CATALOGUE_RATES: ReadonlyArray<readonly [number, number]> = [
  [32, 30],
  [24, 22],
  [51, 47.5],
]

type SectionSeed = Omit<PricingSection, 'parameters'> & { parameters: ParameterSeed[] }

const SECTION_SEEDS: SectionSeed[] = [
  {
    id: 'catalogue',
    icon: 'file-spreadsheet',
    name: 'Product catalogue',
    hint: 'SKU · Net selling prices per m²',
    parameters: [
      ...CATALOGUE_RATES.flatMap(([base, tier], index) => [
        eur(`${index}0`, `${PANEL_PRODUCTS[index]} standard`, base, '', 0.01),
        eur(`${index}1`, `${PANEL_PRODUCTS[index]} volume`, tier, '', 0.01),
      ]),
      choose('basis', 'Pricing method', 0, ['Catalogue', 'Factory cost']),
      num('volume', 'Volume rate from', 200, 'm²', 1, 100000),
      num('minArea', 'Minimum invoice', 1, 'm²', 1, 10000),
    ],
  },
  {
    id: 'geometry',
    icon: 'ruler',
    name: 'Panel dimensions & tooling',
    hint: 'Net cover, feed stock and cut limits',
    parameters: PROFILES.flatMap((profile, index) =>
      [
        num(`width${index}`, 'Cover width', profile[0], 'mm', 100, 3000),
        num(`blank${index}`, 'Coil width', profile[1], 'mm', 100, 4000),
        num(`height${index}`, index === 0 ? 'Seam height' : 'Rib height', profile[2], 'mm', 1, 250),
        num(`gauge${index}`, 'Face gauge', profile[3], 'mm', 0.15, 3, 0.01),
        num(`length${index}`, 'Cut length', profile[4], 'mm', 500, 24000),
        num(`limit${index}`, 'Line limit', profile[5], 'mm', 500, 24000),
      ].map((item) => ({ ...item, family: index as 0 | 1 | 2 })),
    ),
  },
  {
    id: 'nesting',
    icon: 'triangle',
    name: 'Roof geometry & cutting',
    hint: 'Pitch, order rounding and overlap',
    parameters: [
      num('pitch', 'Pitch threshold', 30, '°', 1, 89),
      pct('low', 'Below threshold', 5),
      pct('high', 'At or above', 10),
      choose('order', 'Invoice quantity', 0, ['Whole m²', 'Full panels']),
      num('lap', 'End overlap', 0, 'mm', 0, 600),
      num('tail', 'End trimming', 30, 'mm', 0, 300),
      num('spares', 'Spare panels', 0, 'pcs', 0, 500),
      pct('complex', 'Valleys & openings', 0, 50),
      num('round', 'Cut increment', 5, 'mm', 1, 100),
    ],
  },
  {
    id: 'steel',
    icon: 'layers',
    name: 'Coil stock & surface finish',
    hint: 'Material cost per tonne and finishes per m²',
    parameters: [
      eur('steel', 'Coated coil', 1140, '/ t', 0.01),
      num('density', 'Steel density', 7850, 'kg/m³', 1000, 10000),
      pct('processLoss', 'Process scrap', 2, 30),
      eur('scrap', 'Scrap recovery', 190, '/ t'),
      choose('finish', 'Top coat', 0, ['Polyester', 'Matte PUR', 'PVDF']),
      eur('pe', 'Polyester', 0.65, '/ m²'),
      eur('pur', 'Matte PUR', 1.25, '/ m²'),
      eur('pvdf', 'PVDF', 2.45, '/ m²'),
      eur('film', 'Protective film', 0.28, '/ m²'),
      flag('felt', 'Acoustic backing'),
      eur('feltRate', 'Fleece lamination', 2.3, '/ m²'),
      eur('paint', 'Custom colour lot', 0, '/ run'),
    ],
  },
  {
    id: 'core',
    icon: 'box',
    name: 'Insulated panel build-up',
    hint: 'INSUL only · Core, inner facing and lamination',
    parameters: [
      choose('core', 'Insulation core', 0, ['PIR', 'Mineral wool']),
      num('thick', 'Core thickness', 100, 'mm', 30, 300, 5),
      num('liner', 'Inner gauge', 0.4, 'mm', 0.15, 2, 0.01),
      num('pirDensity', 'PIR density', 40, 'kg/m³', 1, 250),
      eur('pirCost', 'PIR stock', 116, '/ m³'),
      eur('lining', 'Inner coil', 1050, '/ t'),
      num('woolDensity', 'Wool density', 110, 'kg/m³', 1, 300),
      eur('woolCost', 'Mineral wool', 142, '/ m³'),
      pct('coreScrap', 'Core trim loss', 3, 50),
      num('bond', 'Lamination adhesive', 260, 'g/m²', 0, 2000),
      eur('bondCost', 'Bonding agent', 4.6, '/ kg'),
    ],
  },
  {
    id: 'factory',
    icon: 'settings-2',
    name: 'Production routing',
    hint: 'Line time, labour, tooling and inspection',
    parameters: [
      num('speed', 'Forming speed', 16, 'm/min', 1, 200, 0.1),
      num('setup', 'Line setup', 35, 'min', 0, 600),
      num('changeover', 'Tool change', 12, 'min', 0, 600),
      num('run', 'Batch size', 100, 'pcs', 1, 2000),
      num('cycle', 'Shear cycle', 8, 'sec', 0, 300),
      num('crew', 'Operators', 2, 'people', 1, 30),
      eur('op', 'Labour', 28, '/ h'),
      eur('machine', 'Machine rate', 125, '/ h'),
      eur('qa', 'QC inspection', 18, '/ batch'),
      num('kw', 'Line load', 32, 'kW', 0, 2500, 0.1),
      eur('power', 'Power tariff', 0.23, '/ kWh'),
      pct('burden', 'Factory overhead', 12),
    ],
  },
  {
    id: 'membrane',
    icon: 'sheet',
    name: 'Underlay & separation layers',
    hint: 'Full-roll takeoff with net coverage',
    toggle: 'under',
    parameters: [
      flag('under', 'Quote underlay'),
      choose('underType', 'Underlay type', 1, ['Breather membrane', '3D separation mat']),
      num('rollWidth', 'Roll width', 1500, 'mm', 300, 4500),
      num('rollLength', 'Roll length', 30, 'm', 1, 250, 0.1),
      num('rollLap', 'Side lap', 100, 'mm', 0, 500),
      num('rollEnd', 'End lap', 150, 'mm', 0, 500),
      pct('rollWaste', 'Detail allowance', 5, 50),
      eur('breather', 'Membrane', 79, '/ roll'),
      eur('mesh', '3D mat', 168, '/ roll'),
      num('vapArea', 'Vapour barrier', 0, 'm²', 0, 50000),
      num('vapYield', 'Barrier yield', 70, 'm²/roll', 1, 250),
      eur('vapRate', 'Vapour barrier roll', 102, '/ roll'),
    ],
  },
  {
    id: 'adhesives',
    icon: 'package',
    name: 'Adhesives, tapes & sealants',
    hint: 'Bead yield, joint length and pack rounding',
    toggle: 'chem',
    parameters: [
      flag('chem', 'Quote consumables'),
      num('seals', 'Bonded joints', 48, 'm', 0, 5000, 0.1),
      choose('bead', 'Adhesive bead', 0, ['5 mm', '8 mm']),
      choose('cartridge', 'Cartridge volume', 0, ['310 ml', '600 ml']),
      num('yield5', '5 mm yield · 310 ml', 15, 'm', 0.1, 100, 0.1),
      num('yield8', '8 mm yield · 310 ml', 6, 'm', 0.1, 100, 0.1),
      num('foil5', '5 mm yield · 600 ml', 30, 'm', 0.1, 100, 0.1),
      num('foil8', '8 mm yield · 600 ml', 12, 'm', 0.1, 100, 0.1),
      eur('tube', 'Adhesive · 310 ml', 9.5, '/ pc'),
      eur('foil', 'Adhesive · 600 ml', 16.5, '/ pc'),
      num('tape', 'Seam tape run', 126, 'm', 0, 20000, 0.1),
      num('tapeLen', 'Seam tape roll', 25, 'm', 1, 200),
      eur('tapeRate', 'Seam tape', 16, '/ roll'),
      num('nail', 'Nail seal run', 60, 'm', 0, 20000, 0.1),
      num('nailRoll', 'Nail seal roll', 30, 'm', 1, 200),
      eur('nailRate', 'Nail sealing tape', 19, '/ roll'),
      num('primer', 'Primed surface', 8, 'm²', 0, 5000, 0.1),
      num('primerYield', 'Primer coverage', 10, 'm²/can', 0.1, 100, 0.1),
      eur('primerRate', 'Primer', 24, '/ can'),
    ],
  },
  {
    id: 'fixings',
    icon: 'package-open',
    name: 'Clips, screws & washers',
    hint: 'Full boxes · Consumption by area and panel',
    toggle: 'fix',
    parameters: [
      flag('fix', 'Quote fasteners'),
      num('screws', 'Panel fasteners', 6, 'pcs/m²', 0, 50, 0.1),
      num('screwBox', 'Screw pack', 250, 'pcs', 1, 5000),
      eur('screwPrice', 'Screw box', 29, '/ box'),
      num('clips', 'Sliding clips', 0, 'pcs/panel', 0, 150),
      num('clipBox', 'Clip pack', 100, 'pcs', 1, 1000),
      eur('clipPrice', 'Clip box', 49, '/ box'),
      num('stitch', 'Stitch screws', 3, 'pcs/m', 0, 30, 0.1),
      num('stitchBox', 'Stitch pack', 100, 'pcs', 1, 5000),
      eur('stitchPrice', 'Stitch box', 12.5, '/ box'),
      pct('fastWaste', 'Fastener reserve', 4, 50),
      eur('washers', 'EPDM washers', 3.5, '/ 100'),
    ],
  },
  {
    id: 'flashings',
    icon: 'triangle',
    name: 'Flashings & edge trims',
    hint: 'Ridge, eaves, verge and valleys',
    parameters: [
      eur('ridge', 'Ridge caps', 18, '/ m', 0.01),
      num('trimLen', 'Trim stock length', 2000, 'mm', 500, 8000),
      num('trimLap', 'Trim overlap', 100, 'mm', 0, 500),
      flag('roundTrim', 'Bill full lengths'),
      num('eaves', 'Eaves run', 0, 'm', 0, 5000),
      eur('eavesRate', 'Drip edge', 10, '/ m'),
      num('verge', 'Verge run', 0, 'm', 0, 5000),
      eur('vergeRate', 'Barge flashing', 15, '/ m'),
      num('valley', 'Valley run', 0, 'm', 0, 5000),
      eur('valleyRate', 'Valley flashing', 23, '/ m'),
      num('vent', 'Vent strip run', 0, 'm', 0, 5000),
      eur('ventRate', 'Vent strip', 7, '/ m'),
    ],
  },
  {
    id: 'freight',
    icon: 'truck',
    name: 'Packing & delivery',
    hint: 'Pack limits, truck capacity, load length and mileage',
    parameters: [
      num('panelPack', 'Stack height limit', 1300, 'mm', 400, 3500),
      num('countPack', 'Panels per pack', 30, 'pcs', 1, 200),
      num('maxPack', 'Pack weight limit', 1500, 'kg', 50, 10000),
      eur('skid', 'Pallet & wrapping', 0, '/ pack'),
      num('capacity', 'Truck payload', 14000, 'kg', 500, 40000),
      num('stacks', 'Packs per truck', 14, 'packs', 1, 100),
      eur('delivery', 'Base delivery', 180, '/ trip', 0.01),
      num('route', 'Route length', 65, 'km', 0, 10000),
      num('freeKm', 'Included distance', 80, 'km', 0, 10000),
      eur('perKm', 'Additional mileage', 1.9, '/ km'),
      num('oversize', 'Long load above', 8000, 'mm', 1000, 24000),
      eur('longFee', 'Long load fee', 155, '/ trip'),
      eur('unload', 'Crane unloading', 0, '/ trip'),
    ],
  },
  {
    id: 'terms',
    icon: 'calculator',
    name: 'Commercial terms',
    hint: 'Rate protection, discounts and validity',
    parameters: [
      pct('margin', 'Target gross margin', 32, 85),
      pct('floor', 'Minimum margin', 0, 80),
      pct('tierRebate', 'Factory volume rebate', 3, 80),
      pct('discount', 'Account discount', 0, 80),
      pct('express', 'Rush production', 0, 100),
      num('validity', 'Quote validity', 14, 'days', 1, 365),
    ],
  },
]

export const PRICING_SECTIONS: PricingSection[] = SECTION_SEEDS.map((section) => ({
  ...section,
  parameters: section.parameters.map((parameter) => ({ ...parameter, section: section.id })),
}))

export const PRICING_PARAMETERS: PricingParameter[] = PRICING_SECTIONS.flatMap((section) => section.parameters)

export const PRICING_PARAMETER_COUNT = PRICING_PARAMETERS.length

export const PRICING_PARAMETERS_BY_KEY: ReadonlyMap<string, PricingParameter> = new Map(
  PRICING_PARAMETERS.map((parameter) => [parameter.key, parameter]),
)

export function getPricingParameter(key: string): PricingParameter | undefined {
  return PRICING_PARAMETERS_BY_KEY.get(key)
}

export function parameterDisplayName(parameter: PricingParameter): string {
  if (parameter.family === undefined) return parameter.label
  return `${PANEL_CODES[parameter.family]} · ${parameter.label}`
}

export function defaultPricingRules(): PricingRules {
  const rules: PricingRules = {}
  for (const parameter of PRICING_PARAMETERS) rules[parameter.key] = parameter.default
  return rules
}

export function normalizePricingValue(parameter: PricingParameter, value: unknown): PricingRuleValue | undefined {
  if (parameter.type === 'toggle') {
    if (typeof value === 'boolean') return value
    if (value === 1 || value === 0) return value === 1
    return undefined
  }
  const numeric = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : Number.NaN
  if (!Number.isFinite(numeric)) return undefined
  if (parameter.type === 'select') {
    const index = Math.round(numeric)
    if (!parameter.options || index < 0 || index >= parameter.options.length) return undefined
    return index
  }
  return numeric
}

export function mergePricingRules(saved: Record<string, unknown> | null | undefined, base: PricingRules = defaultPricingRules()): PricingRules {
  const rules: PricingRules = { ...base }
  if (!saved) return rules
  for (const parameter of PRICING_PARAMETERS) {
    if (!(parameter.key in saved)) continue
    const value = normalizePricingValue(parameter, saved[parameter.key])
    if (value !== undefined) rules[parameter.key] = value
  }
  return rules
}

export function isValueInRange(parameter: PricingParameter, value: PricingRuleValue): boolean {
  if (parameter.type !== 'number') return true
  if (typeof value !== 'number' || !Number.isFinite(value)) return false
  const min = parameter.min ?? 0
  const max = parameter.max ?? Number.MAX_SAFE_INTEGER
  if (value < min || value > max) return false
  const step = parameter.step ?? 1
  const ratio = (value - min) / step
  return Math.abs(ratio - Math.round(ratio)) <= 0.00001
}
