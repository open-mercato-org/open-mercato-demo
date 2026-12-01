import {
  COMPANY_IMPORT_MAX_ROWS,
  CONNECTIONS_IMPORT_MAX_ROWS,
  TEXT_LIMITS,
} from '../data/constants'
import { normalizeCompanyName, normalizeDomain, parseHeadcount } from './rules'

export function detectDelimiter(text: string): ',' | ';' {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? ''
  const commas = (firstLine.match(/,/g) ?? []).length
  const semicolons = (firstLine.match(/;/g) ?? []).length
  return semicolons > commas ? ';' : ','
}

export function parseCsvRows(text: string, delimiter: ',' | ';' = detectDelimiter(text)): string[][] {
  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  const rows: string[][] = []
  let row: string[] = []
  let value = ''
  let inQuotes = false
  for (let index = 0; index < normalized.length; index += 1) {
    const character = normalized[index]
    if (character === '"') {
      if (inQuotes && normalized[index + 1] === '"') {
        value += '"'
        index += 1
        continue
      }
      inQuotes = !inQuotes
      continue
    }
    if (!inQuotes && character === delimiter) {
      row.push(value)
      value = ''
      continue
    }
    if (!inQuotes && character === '\n') {
      row.push(value)
      if (row.some((cell) => cell.trim().length > 0)) rows.push(row)
      row = []
      value = ''
      continue
    }
    value += character
  }
  if (value.length > 0 || row.length > 0) {
    row.push(value)
    if (row.some((cell) => cell.trim().length > 0)) rows.push(row)
  }
  return rows
}

function normalizeHeader(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
}

export const COMPANY_CSV_COLUMNS = ['name', 'domain', 'website', 'industry', 'country', 'headcount', 'notes'] as const
export type CompanyCsvColumn = (typeof COMPANY_CSV_COLUMNS)[number]

export type CompanyCsvRecord = {
  name: string
  domain: string | null
  websiteUrl: string | null
  industry: string | null
  country: string | null
  headcount: number | null
  notes: string | null
}

export type CompanyCsvRowStatus = 'new' | 'existing' | 'invalid'

export type CompanyCsvRow = {
  line: number
  status: CompanyCsvRowStatus
  errors?: Record<string, string>
  record: CompanyCsvRecord | null
  match?: { customerCompanyId: string; displayName: string | null; matchedBy: 'domain' | 'name' } | null
}

export type CompanyCsvParseResult =
  | { ok: true; rows: CompanyCsvRow[] }
  | { ok: false; error: 'empty_file' | 'missing_name_column' | 'too_many_rows'; limit?: number; count?: number }

const COLUMN_LIMITS: Record<CompanyCsvColumn, number> = {
  name: TEXT_LIMITS.companyName,
  domain: TEXT_LIMITS.domain,
  website: TEXT_LIMITS.websiteUrl,
  industry: TEXT_LIMITS.industry,
  country: TEXT_LIMITS.country,
  headcount: 12,
  notes: TEXT_LIMITS.notes,
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

function cell(row: string[], index: number | undefined): string {
  if (index === undefined || index < 0) return ''
  return (row[index] ?? '').trim()
}

export function parseCompanyCsv(text: string, maxRows: number = COMPANY_IMPORT_MAX_ROWS): CompanyCsvParseResult {
  const rows = parseCsvRows(text)
  if (rows.length === 0) return { ok: false, error: 'empty_file' }
  const [headerRow, ...dataRows] = rows
  const headers = (headerRow ?? []).map(normalizeHeader)
  const indexOf = (column: CompanyCsvColumn): number | undefined => {
    const aliases: Record<CompanyCsvColumn, string[]> = {
      name: ['name', 'company', 'company_name'],
      domain: ['domain'],
      website: ['website', 'website_url', 'url'],
      industry: ['industry'],
      country: ['country', 'hq_country'],
      headcount: ['headcount', 'employees', 'size'],
      notes: ['notes', 'note'],
    }
    const found = headers.findIndex((header) => aliases[column].includes(header))
    return found >= 0 ? found : undefined
  }
  const columnIndex = Object.fromEntries(COMPANY_CSV_COLUMNS.map((column) => [column, indexOf(column)])) as Record<
    CompanyCsvColumn,
    number | undefined
  >
  if (columnIndex.name === undefined) return { ok: false, error: 'missing_name_column' }
  if (dataRows.length > maxRows) return { ok: false, error: 'too_many_rows', limit: maxRows, count: dataRows.length }

  const seenKeys = new Map<string, number>()
  const parsed: CompanyCsvRow[] = dataRows.map((row, offset) => {
    const line = offset + 2
    const errors: Record<string, string> = {}
    const values = Object.fromEntries(
      COMPANY_CSV_COLUMNS.map((column) => [column, cell(row, columnIndex[column])]),
    ) as Record<CompanyCsvColumn, string>
    for (const column of COMPANY_CSV_COLUMNS) {
      if (values[column].length > COLUMN_LIMITS[column]) errors[column] = 'prospects.import.errors.tooLong'
    }
    if (!values.name) errors.name = 'prospects.import.errors.nameRequired'
    if (values.website && !errors.website && !isHttpUrl(values.website)) errors.website = 'prospects.import.errors.invalidUrl'
    if (values.country && !errors.country && !/^[A-Za-z]{2}$/.test(values.country)) {
      errors.country = 'prospects.import.errors.invalidCountry'
    }
    const headcount = values.headcount ? parseHeadcount(values.headcount) : null
    if (values.headcount && !errors.headcount && headcount === null) errors.headcount = 'prospects.import.errors.invalidHeadcount'
    const domain = normalizeDomain(values.domain) ?? normalizeDomain(values.website)
    if (values.domain && !errors.domain && (!domain || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain))) {
      errors.domain = 'prospects.import.errors.invalidDomain'
    }
    if (Object.keys(errors).length > 0) return { line, status: 'invalid', errors, record: null }
    const dedupeKey = domain ? `d:${domain}` : `n:${normalizeCompanyName(values.name)}`
    const firstLine = seenKeys.get(dedupeKey)
    if (firstLine !== undefined) {
      return { line, status: 'invalid', errors: { name: 'prospects.import.errors.duplicateInFile' }, record: null }
    }
    seenKeys.set(dedupeKey, line)
    return {
      line,
      status: 'new',
      record: {
        name: values.name,
        domain,
        websiteUrl: values.website || null,
        industry: values.industry || null,
        country: values.country ? values.country.toUpperCase() : null,
        headcount,
        notes: values.notes || null,
      },
    }
  })
  return { ok: true, rows: parsed }
}

export type LinkedInConnectionRecord = {
  fullName: string
  firstName: string
  lastName: string
  profileUrl: string | null
  companyName: string | null
  position: string | null
  connectedOn: string | null
}

export type LinkedInParseResult =
  | { ok: true; records: LinkedInConnectionRecord[]; skipped: Array<{ line: number; errors: Record<string, string> }> }
  | { ok: false; error: 'missing_header' | 'too_many_rows'; limit?: number; count?: number }

const MONTHS: Record<string, string> = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
}

export function parseConnectedOn(value: string): string | null {
  const trimmed = value.trim()
  if (!trimmed) return null
  const iso = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`
  const linkedIn = trimmed.match(/^(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})$/)
  if (linkedIn) {
    const month = MONTHS[linkedIn[2].toLowerCase()]
    if (!month) return null
    return `${linkedIn[3]}-${month}-${linkedIn[1].padStart(2, '0')}`
  }
  return null
}

export function parseLinkedInConnectionsCsv(
  text: string,
  maxRows: number = CONNECTIONS_IMPORT_MAX_ROWS,
): LinkedInParseResult {
  const rows = parseCsvRows(text, ',')
  const headerIndex = rows.findIndex((row) => {
    const normalized = row.map(normalizeHeader)
    return normalized.includes('first_name') && normalized.includes('last_name')
  })
  if (headerIndex < 0) return { ok: false, error: 'missing_header' }
  const headers = (rows[headerIndex] ?? []).map(normalizeHeader)
  const dataRows = rows.slice(headerIndex + 1)
  if (dataRows.length > maxRows) return { ok: false, error: 'too_many_rows', limit: maxRows, count: dataRows.length }
  const column = (name: string) => {
    const found = headers.indexOf(name)
    return found >= 0 ? found : undefined
  }
  const firstNameIndex = column('first_name')
  const lastNameIndex = column('last_name')
  const urlIndex = column('url') ?? column('profile_url')
  const companyIndex = column('company')
  const positionIndex = column('position')
  const connectedOnIndex = column('connected_on')

  const records: LinkedInConnectionRecord[] = []
  const skipped: Array<{ line: number; errors: Record<string, string> }> = []
  dataRows.forEach((row, offset) => {
    const line = headerIndex + offset + 2
    const firstName = cell(row, firstNameIndex)
    const lastName = cell(row, lastNameIndex)
    const fullName = `${firstName} ${lastName}`.trim().replace(/\s+/g, ' ')
    const profileUrl = cell(row, urlIndex)
    const companyName = cell(row, companyIndex)
    const position = cell(row, positionIndex)
    const errors: Record<string, string> = {}
    if (!fullName) errors.name = 'prospects.connections.errors.nameRequired'
    if (fullName.length > TEXT_LIMITS.connectionName) errors.name = 'prospects.import.errors.tooLong'
    if (profileUrl.length > TEXT_LIMITS.profileUrl) errors.url = 'prospects.import.errors.tooLong'
    if (profileUrl && !errors.url && !isHttpUrl(profileUrl)) errors.url = 'prospects.import.errors.invalidUrl'
    if (companyName.length > TEXT_LIMITS.connectionCompany) errors.company = 'prospects.import.errors.tooLong'
    if (position.length > TEXT_LIMITS.connectionPosition) errors.position = 'prospects.import.errors.tooLong'
    if (Object.keys(errors).length > 0) {
      skipped.push({ line, errors })
      return
    }
    records.push({
      fullName,
      firstName,
      lastName,
      profileUrl: profileUrl || null,
      companyName: companyName || null,
      position: position || null,
      connectedOn: parseConnectedOn(cell(row, connectedOnIndex)),
    })
  })
  return { ok: true, records, skipped }
}
