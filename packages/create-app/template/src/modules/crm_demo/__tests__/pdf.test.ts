import { PDFDocument } from 'pdf-lib'
import { ANNA_REQUEST, calculateQuote } from '../lib/pricing/calculate'
import { defaultPricingRules } from '../lib/pricing/definitions'
import { quoteDates, renderQuotePdf } from '../lib/pdf'
import type { OrderDetail } from '../lib/types'

function sampleOrder(overrides: Partial<OrderDetail> = {}): OrderDetail {
  const calculation = calculateQuote(ANNA_REQUEST, defaultPricingRules(), 3)
  return {
    id: '00000000-0000-4000-8000-000000000001',
    dealId: null,
    quoteId: null,
    orderNumber: 1048,
    kind: 'generated',
    sequenceNo: 101,
    stage: 'drafts',
    step: 'draft',
    stepLabel: 'Draft ready',
    progress: 1,
    companyName: 'Alder Construction',
    contactName: 'Anna Meyer',
    contactEmail: 'anna@alder.example',
    project: 'Riverside Yard',
    city: 'Utrecht',
    subject: 'Roof panels for Riverside Yard – “urgent”',
    excerpt: '',
    receivedLabel: null,
    missing: [],
    quoteNumber: 'Q-1048',
    quoteTotal: calculation.net,
    agentMode: 'scripted',
    agentNote: null,
    draftReadyAt: null,
    sentAt: null,
    replyReceivedAt: null,
    replyReviewedAt: null,
    hasUnreadReply: false,
    createdAt: '2026-12-17T09:00:00.000Z',
    updatedAt: '2026-12-17T09:00:00.000Z',
    inboundBody: 'Hi, 240 m² roof at 35°, 12 m ridge.',
    extracted: { panel: 0, areaM2: 240, pitchDeg: 35, ridgeM: 12, city: 'Utrecht', site: 'Riverside Yard', question: null },
    missingRequest: null,
    activity: [],
    calculation,
    rulesVersion: 3,
    draftSubject: null,
    draftBody: null,
    sentSubject: null,
    sentBody: null,
    replyBody: null,
    quoteCreatedAt: '2026-12-17T09:01:00.000Z',
    ...overrides,
  }
}

function header(bytes: Uint8Array): string {
  return Buffer.from(bytes.slice(0, 5)).toString('latin1')
}

describe('crm_demo quote PDF', () => {
  it('renders a valid PDF with at least one page', async () => {
    const bytes = await renderQuotePdf(sampleOrder(), { brandName: 'Open Mercato Roofing' })
    expect(header(bytes)).toBe('%PDF-')
    const parsed = await PDFDocument.load(bytes)
    expect(parsed.getPageCount()).toBeGreaterThan(0)
    expect(parsed.getTitle()).toBe('Quote Q-1048')
  })

  it('survives characters outside WinAnsi and many lines', async () => {
    const base = sampleOrder()
    const calculation = base.calculation!
    const lines = Array.from({ length: 60 }, (_, index) => ({
      label: `Panel ≥ ${index} m² × 1.10 → łączenie ${'very long description '.repeat(3)}`,
      qty: index + 0.5,
      unit: 'm²',
      unitPrice: 30,
      amount: 30 * (index + 0.5),
    }))
    const bytes = await renderQuotePdf(
      sampleOrder({ companyName: 'Żółć Budowa', calculation: { ...calculation, lines } }),
      { brandName: '' },
    )
    expect(header(bytes)).toBe('%PDF-')
    const parsed = await PDFDocument.load(bytes)
    expect(parsed.getPageCount()).toBeGreaterThan(1)
  })

  it('computes validity from the quote creation date', () => {
    const { validUntil, validityDays } = quoteDates(sampleOrder())
    expect(validUntil.getTime() - new Date('2026-12-17T09:01:00.000Z').getTime()).toBe(validityDays * 86400000)
  })
})
