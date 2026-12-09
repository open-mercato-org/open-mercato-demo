export type SelenaInvoiceLineSeed = {
  sku: string
  quantity: number
  lotNumber: string | null
}

export type SelenaInvoiceSeed = {
  invoiceNumber: string
  orderNumber: string
  customerKey: string
  issueDate: string
  lines: readonly SelenaInvoiceLineSeed[]
}

export const SELENA_INVOICES: readonly SelenaInvoiceSeed[] = [
  {
    invoiceNumber: 'FV/PT/2611/0193',
    orderNumber: 'ZS/PT/2611/0188',
    customerKey: 'construmat-porto',
    issueDate: '2026-11-20',
    lines: [
      { sku: 'FOAM-PRO65-S', quantity: 240, lotNumber: 'L2611-0312' },
      { sku: 'GUN-PRO', quantity: 6, lotNumber: null },
      { sku: 'CLEAN-1', quantity: 24, lotNumber: null },
    ],
  },
  {
    invoiceNumber: 'FV/PT/2611/0207',
    orderNumber: 'ZS/PT/2611/0201',
    customerKey: 'construmat-porto',
    issueDate: '2026-11-25',
    lines: [
      { sku: 'FOAM-PRO65-S', quantity: 120, lotNumber: 'L2611-0457' },
      { sku: 'ACR-1', quantity: 48, lotNumber: null },
    ],
  },
  {
    invoiceNumber: 'FV/PT/2610/0151',
    orderNumber: 'ZS/PT/2610/0147',
    customerKey: 'construmat-porto',
    issueDate: '2026-10-22',
    lines: [
      { sku: 'FOAM-ADH-1', quantity: 60, lotNumber: null },
      { sku: 'ACR-1', quantity: 96, lotNumber: null },
    ],
  },
  {
    invoiceNumber: 'FV/PL/2611/0412',
    orderNumber: 'ZS/PL/2611/0405',
    customerKey: 'budmax-hurt',
    issueDate: '2026-11-12',
    lines: [
      { sku: 'FOAM-STD-S', quantity: 960, lotNumber: 'L2610-0733' },
      { sku: 'CLEAN-1', quantity: 120, lotNumber: null },
    ],
  },
  {
    invoiceNumber: 'FV/PL/2611/0455',
    orderNumber: 'ZS/PL/2611/0449',
    customerKey: 'budmax-hurt',
    issueDate: '2026-11-18',
    lines: [
      { sku: 'FOAM-PRO65-S', quantity: 360, lotNumber: 'L2611-0457' },
      { sku: 'FOAM-PRO65-W', quantity: 240, lotNumber: 'L2610-0988' },
      { sku: 'GUN-PRO', quantity: 12, lotNumber: null },
    ],
  },
  {
    invoiceNumber: 'FV/RO/2611/0088',
    orderNumber: 'ZS/RO/2611/0085',
    customerKey: 'materiale-cluj',
    issueDate: '2026-11-16',
    lines: [
      { sku: 'FOAM-PRO65-S', quantity: 240, lotNumber: 'L2611-0457' },
      { sku: 'ACR-1', quantity: 120, lotNumber: null },
    ],
  },
  {
    invoiceNumber: 'FV/ES/2611/0061',
    orderNumber: 'ZS/ES/2611/0058',
    customerKey: 'ferreteria-levante',
    issueDate: '2026-11-10',
    lines: [
      { sku: 'SIL-SAN-1', quantity: 144, lotNumber: 'L2611-0501' },
      { sku: 'FOAM-ADH-1', quantity: 48, lotNumber: null },
    ],
  },
  {
    invoiceNumber: 'FV/PL/2610/0398',
    orderNumber: 'ZS/PL/2610/0391',
    customerKey: 'okna-serwis-krakow',
    issueDate: '2026-10-28',
    lines: [
      { sku: 'WINS-TAPE-IN', quantity: 50, lotNumber: null },
      { sku: 'WINS-TAPE-OUT', quantity: 50, lotNumber: null },
      { sku: 'WINS-FOIL-L', quantity: 24, lotNumber: null },
    ],
  },
  {
    invoiceNumber: 'FV/PL/2611/0470',
    orderNumber: 'ZS/PL/2611/0466',
    customerKey: 'okna-serwis-krakow',
    issueDate: '2026-11-27',
    lines: [
      { sku: 'FOAM-PRO65-W', quantity: 120, lotNumber: 'L2610-0988' },
      { sku: 'SIL-SAN-1', quantity: 36, lotNumber: 'L2611-0501' },
    ],
  },
]
