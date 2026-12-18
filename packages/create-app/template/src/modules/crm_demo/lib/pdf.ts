import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import type { OrderDetail, QuoteLine } from './types'

export type QuotePdfOptions = { brandName: string }

export const QUOTE_SELLER = {
  name: 'Open Mercato Roofing',
  addressLines: ['Oudegracht 120', '3511 AW Utrecht', 'The Netherlands'],
  email: 'sales@roofing.example',
} as const

const PAGE_WIDTH = 595.28
const PAGE_HEIGHT = 841.89
const MARGIN_X = 48
const MARGIN_TOP = 56
const MARGIN_BOTTOM = 72
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2
const DAY_MS = 86400000

const INK = rgb(0.11, 0.11, 0.11)
const MUTED = rgb(0.42, 0.42, 0.42)
const RULE = rgb(0.84, 0.84, 0.84)
const BAND = rgb(0.95, 0.95, 0.95)

const CHARACTER_REPLACEMENTS: Record<string, string> = {
  '\u2248': '~',
  '\u2264': '<=',
  '\u2265': '>=',
  '\u2192': '->',
  '\u2190': '<-',
  '\u2212': '-',
  '\u2010': '-',
  '\u2011': '-',
  '\u2012': '-',
  '\u2032': "'",
  '\u2033': '"',
  '\u2002': ' ',
  '\u2003': ' ',
  '\u2007': ' ',
  '\u2008': ' ',
  '\u2009': ' ',
  '\u200a': ' ',
  '\u202f': ' ',
  '\u200b': '',
  '\u00b3': '3',
  '\u0142': 'l',
  '\u0141': 'L',
  '\u2713': 'v',
  '\u2714': 'v',
}

const encodableCache = new Map<string, boolean>()

function canEncode(font: PDFFont, char: string): boolean {
  const cached = encodableCache.get(char)
  if (cached !== undefined) return cached
  let ok = true
  try {
    font.encodeText(char)
  } catch {
    ok = false
  }
  encodableCache.set(char, ok)
  return ok
}

export function sanitizePdfText(value: string, font: PDFFont): string {
  let result = ''
  for (const char of value.replace(/\r\n?/g, '\n').replace(/\t/g, ' ')) {
    if (char === '\n') {
      result += ' '
      continue
    }
    const mapped = CHARACTER_REPLACEMENTS[char]
    if (mapped !== undefined) {
      result += mapped
      continue
    }
    if (canEncode(font, char)) {
      result += char
      continue
    }
    const stripped = char.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    if (stripped && stripped !== char && [...stripped].every((part) => canEncode(font, part))) {
      result += stripped
      continue
    }
    result += '?'
  }
  return result
}

const moneyFormatter = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' })
const qtyFormatter = new Intl.NumberFormat('en-IE', { maximumFractionDigits: 2 })
const dateFormatter = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

function formatMoney(value: number, currency: string): string {
  if (currency === 'EUR') return moneyFormatter.format(value)
  return new Intl.NumberFormat('en-IE', { style: 'currency', currency }).format(value)
}

function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

export function quoteDates(order: Pick<OrderDetail, 'quoteCreatedAt' | 'createdAt' | 'calculation'>): { issued: Date; validUntil: Date; validityDays: number } {
  const issued = parseDate(order.quoteCreatedAt) ?? parseDate(order.createdAt) ?? new Date()
  const validityDays = order.calculation?.validityDays ?? 30
  return { issued, validUntil: new Date(issued.getTime() + validityDays * DAY_MS), validityDays }
}

type DrawContext = {
  doc: PDFDocument
  regular: PDFFont
  bold: PDFFont
  page: PDFPage
  y: number
  pages: PDFPage[]
}

type TextStyle = { size?: number; bold?: boolean; color?: ReturnType<typeof rgb>; align?: 'left' | 'right' }

function drawText(ctx: DrawContext, text: string, x: number, y: number, style: TextStyle = {}) {
  const font = style.bold ? ctx.bold : ctx.regular
  const size = style.size ?? 10
  const safe = sanitizePdfText(text, font)
  const width = font.widthOfTextAtSize(safe, size)
  const drawX = style.align === 'right' ? x - width : x
  ctx.page.drawText(safe, { x: drawX, y, size, font, color: style.color ?? INK })
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const safe = sanitizePdfText(text, font)
  const words = safe.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let current = ''
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth || !current) {
      current = candidate
    } else {
      lines.push(current)
      current = word
    }
  }
  if (current) lines.push(current)
  return lines.length ? lines : ['']
}

function drawRule(ctx: DrawContext, y: number, color = RULE, thickness = 0.7) {
  ctx.page.drawRectangle({ x: MARGIN_X, y, width: CONTENT_WIDTH, height: thickness, color })
}

function addPage(ctx: DrawContext) {
  ctx.page = ctx.doc.addPage([PAGE_WIDTH, PAGE_HEIGHT])
  ctx.pages.push(ctx.page)
  ctx.y = PAGE_HEIGHT - MARGIN_TOP
}

function ensureSpace(ctx: DrawContext, height: number, onBreak?: () => void) {
  if (ctx.y - height >= MARGIN_BOTTOM) return
  addPage(ctx)
  onBreak?.()
}

const COLUMNS = {
  description: MARGIN_X + 10,
  qtyRight: MARGIN_X + 318,
  unit: MARGIN_X + 326,
  unitPriceRight: MARGIN_X + 430,
  amountRight: MARGIN_X + CONTENT_WIDTH - 10,
}
const DESCRIPTION_WIDTH = COLUMNS.qtyRight - COLUMNS.description - 44

function drawTableHeader(ctx: DrawContext) {
  const height = 24
  ctx.page.drawRectangle({ x: MARGIN_X, y: ctx.y - height, width: CONTENT_WIDTH, height, color: BAND })
  const baseline = ctx.y - 16
  const style: TextStyle = { size: 9, bold: true, color: MUTED }
  drawText(ctx, 'DESCRIPTION', COLUMNS.description, baseline, style)
  drawText(ctx, 'QTY', COLUMNS.qtyRight, baseline, { ...style, align: 'right' })
  drawText(ctx, 'UNIT', COLUMNS.unit, baseline, style)
  drawText(ctx, 'UNIT PRICE', COLUMNS.unitPriceRight, baseline, { ...style, align: 'right' })
  drawText(ctx, 'AMOUNT', COLUMNS.amountRight, baseline, { ...style, align: 'right' })
  ctx.y -= height
}

function drawLine(ctx: DrawContext, line: QuoteLine, currency: string) {
  const size = 10
  const wrapped = wrapText(line.label, ctx.regular, size, DESCRIPTION_WIDTH)
  const height = 10 + wrapped.length * 13
  ensureSpace(ctx, height, () => drawTableHeader(ctx))
  const baseline = ctx.y - 17
  wrapped.forEach((text, index) => drawText(ctx, text, COLUMNS.description, baseline - index * 13, { size }))
  drawText(ctx, qtyFormatter.format(line.qty), COLUMNS.qtyRight, baseline, { size, align: 'right' })
  drawText(ctx, line.unit, COLUMNS.unit, baseline, { size, color: MUTED })
  drawText(ctx, formatMoney(line.unitPrice, currency), COLUMNS.unitPriceRight, baseline, { size, align: 'right' })
  drawText(ctx, formatMoney(line.amount, currency), COLUMNS.amountRight, baseline, { size, bold: true, align: 'right' })
  ctx.y -= height
  drawRule(ctx, ctx.y)
}

function drawParagraph(ctx: DrawContext, text: string, style: TextStyle & { lineHeight?: number } = {}) {
  const size = style.size ?? 10
  const lineHeight = style.lineHeight ?? size + 4
  const font = style.bold ? ctx.bold : ctx.regular
  for (const line of wrapText(text, font, size, CONTENT_WIDTH)) {
    ensureSpace(ctx, lineHeight)
    drawText(ctx, line, MARGIN_X, ctx.y - size, style)
    ctx.y -= lineHeight
  }
}

function drawBlock(ctx: DrawContext, x: number, top: number, title: string, rows: Array<{ text: string; bold?: boolean }>): number {
  drawText(ctx, title, x, top - 9, { size: 8.5, bold: true, color: MUTED })
  let y = top - 27
  rows.forEach((row) => {
    drawText(ctx, row.text, x, y, { size: row.bold ? 11.5 : 10, bold: row.bold, color: row.bold ? INK : MUTED })
    y -= row.bold ? 16 : 14
  })
  return y
}

export async function renderQuotePdf(order: OrderDetail, opts: QuotePdfOptions): Promise<Uint8Array> {
  const calculation = order.calculation
  const currency = calculation?.currency ?? 'EUR'
  const lines = calculation?.lines ?? []
  const net = calculation?.net ?? order.quoteTotal ?? lines.reduce((sum, line) => sum + line.amount, 0)
  const quoteNumber = order.quoteNumber ?? `Q-${order.orderNumber}`
  const { issued, validUntil, validityDays } = quoteDates(order)
  const brandName = opts.brandName.trim() || QUOTE_SELLER.name

  const doc = await PDFDocument.create()
  doc.setTitle(`Quote ${quoteNumber}`)
  doc.setSubject(order.subject)
  doc.setAuthor(brandName)
  doc.setCreator(brandName)
  doc.setProducer('Open Mercato')
  doc.setCreationDate(issued)
  doc.setModificationDate(issued)

  const regular = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const firstPage = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT])
  const ctx: DrawContext = { doc, regular, bold, page: firstPage, pages: [firstPage], y: PAGE_HEIGHT - MARGIN_TOP }

  drawText(ctx, brandName.toUpperCase(), MARGIN_X, ctx.y - 10, { size: 10, bold: true })
  drawText(ctx, 'SALES QUOTE', MARGIN_X + CONTENT_WIDTH, ctx.y - 10, { size: 10, bold: true, color: MUTED, align: 'right' })
  ctx.y -= 22
  drawRule(ctx, ctx.y)
  ctx.y -= 46
  drawText(ctx, `Quote ${quoteNumber}`, MARGIN_X, ctx.y, { size: 26, bold: true })
  ctx.y -= 22
  drawText(ctx, order.subject, MARGIN_X, ctx.y, { size: 12, color: MUTED })

  const metaX = MARGIN_X + CONTENT_WIDTH
  drawText(ctx, `Date  ${dateFormatter.format(issued)}`, metaX, ctx.y + 30, { size: 10, align: 'right' })
  drawText(ctx, `Valid until  ${dateFormatter.format(validUntil)}`, metaX, ctx.y + 15, { size: 10, align: 'right' })
  drawText(ctx, `Currency  ${currency}`, metaX, ctx.y, { size: 10, color: MUTED, align: 'right' })
  ctx.y -= 34

  const blockTop = ctx.y
  const columnWidth = CONTENT_WIDTH / 3
  const sellerEnd = drawBlock(ctx, MARGIN_X, blockTop, 'FROM', [
    { text: QUOTE_SELLER.name, bold: true },
    ...QUOTE_SELLER.addressLines.map((text) => ({ text })),
    { text: QUOTE_SELLER.email },
  ])
  const customerEnd = drawBlock(ctx, MARGIN_X + columnWidth, blockTop, 'PREPARED FOR', [
    { text: order.companyName, bold: true },
    { text: order.contactName },
    { text: order.contactEmail },
  ])
  const extracted = order.extracted
  const projectRows: Array<{ text: string; bold?: boolean }> = [{ text: order.project, bold: true }, { text: extracted?.city ?? order.city }]
  if (extracted?.areaM2 != null) projectRows.push({ text: `${qtyFormatter.format(extracted.areaM2)} m² roof surface` })
  if (extracted?.pitchDeg != null) projectRows.push({ text: `${qtyFormatter.format(extracted.pitchDeg)}° roof pitch` })
  const projectEnd = drawBlock(ctx, MARGIN_X + columnWidth * 2, blockTop, 'PROJECT', projectRows)
  ctx.y = Math.min(sellerEnd, customerEnd, projectEnd) - 18

  drawTableHeader(ctx)
  if (lines.length === 0) {
    ensureSpace(ctx, 30)
    drawText(ctx, 'No priced lines yet.', COLUMNS.description, ctx.y - 18, { size: 10, color: MUTED })
    ctx.y -= 30
    drawRule(ctx, ctx.y)
  }
  for (const line of lines) drawLine(ctx, line, currency)

  ensureSpace(ctx, 60)
  ctx.y -= 30
  drawText(ctx, 'Net total', COLUMNS.description, ctx.y, { size: 13, bold: true })
  drawText(ctx, formatMoney(net, currency), COLUMNS.amountRight, ctx.y, { size: 17, bold: true, align: 'right' })
  ctx.y -= 16
  drawText(ctx, 'Prices exclude VAT.', COLUMNS.description, ctx.y, { size: 9.5, color: MUTED })
  ctx.y -= 28

  if (calculation && extracted?.areaM2 != null) {
    ensureSpace(ctx, 70)
    const noteLines = [
      `Roof surface ${qtyFormatter.format(extracted.areaM2)} m² + ${qtyFormatter.format(calculation.allowancePct)}% allowance for cuts and overlaps = ${qtyFormatter.format(calculation.quantityM2)} m² of panels quoted.`,
      `Priced with pricing rules v${calculation.rulesVersion}.`,
    ]
    const wrapped = noteLines.flatMap((text) => wrapText(text, regular, 9.5, CONTENT_WIDTH - 28))
    const boxHeight = 30 + wrapped.length * 13
    ctx.page.drawRectangle({ x: MARGIN_X, y: ctx.y - boxHeight, width: CONTENT_WIDTH, height: boxHeight, color: BAND })
    drawText(ctx, 'How we calculated your panel quantity', MARGIN_X + 14, ctx.y - 18, { size: 10.5, bold: true })
    wrapped.forEach((text, index) => drawText(ctx, text, MARGIN_X + 14, ctx.y - 34 - index * 13, { size: 9.5, color: MUTED }))
    ctx.y -= boxHeight + 22
  }

  ensureSpace(ctx, 70)
  drawText(ctx, 'Terms', MARGIN_X, ctx.y - 11, { size: 11, bold: true })
  ctx.y -= 20
  drawParagraph(ctx, `This quote is valid for ${validityDays} days, until ${dateFormatter.format(validUntil)}. All prices are in ${currency} and exclude VAT.`, { size: 9.5, color: MUTED })
  drawParagraph(ctx, 'Payment within 30 days of invoice. Delivery as listed; installation is not included.', { size: 9.5, color: MUTED })

  const total = ctx.pages.length
  ctx.pages.forEach((page, index) => {
    ctx.page = page
    drawRule(ctx, 50)
    drawText(ctx, `${QUOTE_SELLER.name}  /  ${QUOTE_SELLER.email}`, MARGIN_X, 34, { size: 8.5, color: MUTED })
    drawText(ctx, `${quoteNumber}  ·  Page ${index + 1} of ${total}`, MARGIN_X + CONTENT_WIDTH, 34, { size: 8.5, color: MUTED, align: 'right' })
  })

  return doc.save()
}
