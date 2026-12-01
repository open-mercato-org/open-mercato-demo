export type PublishedFigureLike = {
  key: string
  label?: string | null
  value: string
  unit?: string | null
}

export type NumericToken = {
  raw: string
  normalized: string
  index: number
}

export type UnlabelledNumber = {
  token: string
  normalized: string
  allowed: string[]
}

export type LabelledNumbersResult = {
  ok: boolean
  offenders: UnlabelledNumber[]
  figuresUsed: PublishedFigureLike[]
  allowed: string[]
}

const NUMBER_PATTERN = /[-+−]?\d+(?:[.,\s]\d{3})*(?:[.,]\d+)?\s?%?/g
const TOKEN_PARTS = /^([-+−]?)(\d+)((?:[.,\s]\d{3})*)([.,]\d+)?(%?)$/
const ORDINAL_SUFFIX = /^(st|nd|rd|th)\b/i
const ACRONYM_SUFFIX = /^[A-Z]{2,}/
const LETTER = /\p{L}/u

function isLetter(char: string | undefined): boolean {
  return typeof char === 'string' && char.length > 0 && LETTER.test(char)
}

export function normalizeNumericToken(raw: string): string | null {
  const compact = raw.replace(/\s+(?=%$)/, '').trim()
  const parts = TOKEN_PARTS.exec(compact)
  if (!parts) return null
  const [, sign, head, thousands, decimals, percent] = parts
  const integer = `${head}${thousands.replace(/[.,\s]/g, '')}`.replace(/^0+(?=\d)/, '')
  const fraction = decimals ? decimals.slice(1).replace(/0+$/, '') : ''
  const magnitude = fraction ? `${integer}.${fraction}` : integer
  const negative = sign === '-' || sign === '−'
  return `${negative ? '-' : ''}${magnitude}${percent}`
}

function isStandaloneYear(compact: string): boolean {
  if (!/^\d{4}$/.test(compact)) return false
  const year = Number(compact)
  return year >= 1900 && year <= 2099
}

export function extractNumericTokens(text: string | null | undefined): NumericToken[] {
  if (!text) return []
  const tokens: NumericToken[] = []
  for (const match of text.matchAll(NUMBER_PATTERN)) {
    const index = match.index ?? 0
    const raw = match[0].trimEnd()
    const end = index + raw.length
    const before = text[index - 1]
    const after = text.slice(end)
    const startsWithDigit = /^\d/.test(raw)
    if (startsWithDigit && isLetter(before)) continue
    if (!raw.endsWith('%')) {
      if (ORDINAL_SUFFIX.test(after)) continue
      if (ACRONYM_SUFFIX.test(after)) continue
    }
    const compact = raw.replace(/^[-+−]/, '')
    if (raw === compact && isStandaloneYear(compact)) continue
    const normalized = normalizeNumericToken(raw)
    if (!normalized) continue
    tokens.push({ raw, normalized, index })
  }
  return tokens
}

function stripSign(value: string): string {
  return value.startsWith('-') ? value.slice(1) : value
}

function isPercentUnit(unit: string | null | undefined): boolean {
  return typeof unit === 'string' && unit.trim() === '%'
}

export function figureTokens(figure: PublishedFigureLike): string[] {
  const percent = isPercentUnit(figure.unit)
  const tokens = extractNumericTokens(figure.value).map((token) =>
    percent && !token.normalized.endsWith('%') ? `${token.normalized}%` : token.normalized,
  )
  return Array.from(new Set(tokens))
}

export function formatFigure(figure: PublishedFigureLike): string {
  const value = figure.value.trim()
  const unit = typeof figure.unit === 'string' ? figure.unit.trim() : ''
  if (!unit) return value
  return unit === '%' ? `${value}%` : `${value} ${unit}`
}

function tokenMatches(token: NumericToken, allowed: string): boolean {
  if (token.normalized === allowed) return true
  if (token.normalized.startsWith('-')) return false
  if (token.raw.startsWith('+') && allowed.startsWith('-')) return false
  return token.normalized === stripSign(allowed)
}

export function checkLabelledNumbers(
  texts: Array<string | null | undefined>,
  figures: readonly PublishedFigureLike[],
): LabelledNumbersResult {
  const figureEntries = figures.map((figure) => ({ figure, tokens: figureTokens(figure) }))
  const allowed = figures.map((figure) => formatFigure(figure))
  const offenders: UnlabelledNumber[] = []
  const used = new Set<PublishedFigureLike>()
  for (const text of texts) {
    for (const token of extractNumericTokens(text)) {
      const owner = figureEntries.find((entry) => entry.tokens.some((allowedToken) => tokenMatches(token, allowedToken)))
      if (owner) {
        used.add(owner.figure)
        continue
      }
      if (!offenders.some((offender) => offender.normalized === token.normalized)) {
        offenders.push({ token: token.raw, normalized: token.normalized, allowed })
      }
    }
  }
  return {
    ok: offenders.length === 0,
    offenders,
    figuresUsed: figures.filter((figure) => used.has(figure)),
    allowed,
  }
}
