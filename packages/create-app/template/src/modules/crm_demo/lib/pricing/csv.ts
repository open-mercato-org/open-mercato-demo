import { PANEL_CODES } from '../constants'
import { validatePricingRules } from './calculate'
import {
  PRICING_PARAMETERS,
  PRICING_PARAMETERS_BY_KEY,
  defaultPricingRules,
  isValueInRange,
  parameterDisplayName,
  type PricingParameter,
  type PricingRuleValue,
  type PricingRules,
} from './definitions'

export const FULL_CSV_HEADER = 'key,parameter,value,unit,options'
export const SHORT_CSV_HEADER = 'code,standard_eur,volume_eur'

export const EXAMPLE_SHORT_CSV = 'code,standard_eur,volume_eur\nSEAM,34.00,31.00\nTRAP,25.00,23.00\nINSUL,52.00,49.00\nRIDGE,19.00,\nDELIVERY,190.00,\n'

export type PricingCsvFormat = 'full' | 'short'

export type PricingCsvParseResult = {
  format: PricingCsvFormat | null
  rules: PricingRules | null
  changedKeys: string[]
  errors: string[]
}

function csvCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

function ruleText(parameter: PricingParameter, value: PricingRuleValue): string {
  if (parameter.type === 'toggle') return value ? 'yes' : 'no'
  if (parameter.type === 'select') return parameter.options?.[Number(value)] ?? String(value)
  if (parameter.cash) return Number(value).toFixed(2)
  return String(value)
}

export function exportRulesCsv(rules: PricingRules): string {
  const rows = PRICING_PARAMETERS.map((parameter) => {
    const value = rules[parameter.key] ?? parameter.default
    const unit = `${parameter.cash ? 'EUR ' : ''}${parameter.unit}`.trim()
    const options = parameter.options?.join(' | ') ?? (parameter.type === 'toggle' ? 'yes | no' : '')
    return [parameter.key, parameterDisplayName(parameter), ruleText(parameter, value), unit, options].map(csvCell).join(',')
  })
  return `${[FULL_CSV_HEADER, ...rows].join('\r\n')}\r\n`
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = []
  let current = ''
  let quoted = false
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]
    if (quoted) {
      if (char === '"' && line[index + 1] === '"') {
        current += '"'
        index += 1
      } else if (char === '"') {
        quoted = false
      } else {
        current += char
      }
    } else if (char === '"') {
      quoted = true
    } else if (char === ',') {
      cells.push(current.trim())
      current = ''
    } else {
      current += char
    }
  }
  cells.push(current.trim())
  return cells
}

export function changedPricingKeys(base: PricingRules, next: PricingRules): string[] {
  return PRICING_PARAMETERS.filter((parameter) => base[parameter.key] !== next[parameter.key]).map((parameter) => parameter.key)
}

function parseFullRows(rows: string[][]): { rules: PricingRules | null; errors: string[] } {
  const next = defaultPricingRules()
  const used = new Set<string>()
  const errors: string[] = []
  for (const row of rows) {
    const [key = '', , rawValue = ''] = row
    const parameter = PRICING_PARAMETERS_BY_KEY.get(key)
    if (!parameter || used.has(key) || !rawValue) {
      errors.push(`Missing, duplicate or unrecognised parameter${key ? ` "${key}"` : ''}. Use the exported template.`)
      continue
    }
    used.add(key)
    const invalid = () => errors.push(`Check the value for ${parameterDisplayName(parameter)}.`)
    if (parameter.type === 'select') {
      const index = parameter.options?.indexOf(rawValue) ?? -1
      if (index < 0) invalid()
      else next[key] = index
    } else if (parameter.type === 'toggle') {
      if (rawValue !== 'yes' && rawValue !== 'no') invalid()
      else next[key] = rawValue === 'yes'
    } else {
      const numeric = Number(rawValue)
      if (!/^\d+(\.\d+)?$/.test(rawValue) || !isValueInRange(parameter, numeric)) invalid()
      else next[key] = parameter.cash ? Math.round(numeric * 100) / 100 : numeric
    }
  }
  if (!errors.length && used.size !== PRICING_PARAMETERS.length) {
    errors.push(`The rules file must include all ${PRICING_PARAMETERS.length} parameters.`)
  }
  return { rules: errors.length ? null : next, errors }
}

function parseShortRows(rows: string[][], base: PricingRules): { rules: PricingRules | null; errors: string[] } {
  const next: PricingRules = { ...base }
  const seen = new Set<string>()
  const allowed = [...PANEL_CODES, 'RIDGE', 'DELIVERY'] as string[]
  const errors: string[] = []
  const rate = (raw: string): number | null => {
    if (!/^\d{1,4}(\.\d{1,2})?$/.test(raw) || Number(raw) <= 0) {
      errors.push('Prices must be between 0.01 and 9999.99 EUR. Use a decimal point.')
      return null
    }
    return Math.round(Number(raw) * 100) / 100
  }
  for (const row of rows) {
    const [code = '', standard = '', volume = ''] = row
    if (row.length !== 3 || !allowed.includes(code) || seen.has(code)) {
      errors.push('Use all five product codes once and three columns per row.')
      continue
    }
    seen.add(code)
    const panelIndex = (PANEL_CODES as readonly string[]).indexOf(code)
    if (panelIndex >= 0) {
      const standardRate = rate(standard)
      const volumeRate = rate(volume)
      if (standardRate !== null) next[`${panelIndex}0`] = standardRate
      if (volumeRate !== null) next[`${panelIndex}1`] = volumeRate
    } else {
      if (volume) {
        errors.push('Leave volume_eur blank for RIDGE and DELIVERY.')
        continue
      }
      const value = rate(standard)
      if (value !== null) next[code.toLowerCase()] = value
    }
  }
  if (!errors.length && seen.size !== allowed.length) errors.push('Include SEAM, TRAP, INSUL, RIDGE and DELIVERY.')
  return { rules: errors.length ? null : next, errors }
}

export function parsePricingCsv(text: string, base: PricingRules): PricingCsvParseResult {
  const lines = text
    .replace(/^\uFEFF/, '')
    .trim()
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
  const rows = lines.map(splitCsvLine)
  const header = (rows.shift() ?? []).join(',')
  let format: PricingCsvFormat | null = null
  let parsed: { rules: PricingRules | null; errors: string[] }
  if (header === FULL_CSV_HEADER) {
    format = 'full'
    parsed = parseFullRows(rows)
  } else if (header === SHORT_CSV_HEADER) {
    format = 'short'
    parsed = parseShortRows(rows, base)
  } else {
    parsed = { rules: null, errors: ['Use the column names from the example CSV.'] }
  }
  const unique = Array.from(new Set(parsed.errors))
  if (!parsed.rules) return { format, rules: null, changedKeys: [], errors: unique }
  const issue = validatePricingRules(parsed.rules)
  if (issue) return { format, rules: null, changedKeys: [], errors: [issue] }
  return { format, rules: parsed.rules, changedKeys: changedPricingKeys(base, parsed.rules), errors: [] }
}
