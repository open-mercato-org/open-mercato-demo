export type SelenaHistoricalOutcome = 'rejected_application_error' | 'approved' | 'resolved' | 'info_requested' | 'closed'

export type SelenaHistoricalClaimSeed = {
  key: string
  customerKey: string
  sku: string
  lotNumber: string | null
  quantity: number
  daysAgo: number
  decisionHours: number
  outcome: SelenaHistoricalOutcome
  goodwillPct: number | null
  summary: string
}

export const SELENA_HISTORY_REF_PREFIX = 'HIST-'

export const SELENA_HISTORICAL_CLAIMS: readonly SelenaHistoricalClaimSeed[] = [
  { key: 'HIST-01', customerKey: 'construmat-porto', sku: 'FOAM-PRO65-S', lotNumber: 'L2609-0114', quantity: 48, daysAgo: 84, decisionHours: 30, outcome: 'rejected_application_error', goodwillPct: 8, summary: 'Foam did not expand, installed at +1°C' },
  { key: 'HIST-02', customerKey: 'budmax-hurt', sku: 'SIL-SAN-1', lotNumber: 'L2609-0201', quantity: 24, daysAgo: 79, decisionHours: 52, outcome: 'resolved', goodwillPct: null, summary: 'Silicone discoloured after two weeks' },
  { key: 'HIST-03', customerKey: 'materiale-cluj', sku: 'FOAM-STD-S', lotNumber: 'L2609-0233', quantity: 36, daysAgo: 74, decisionHours: 20, outcome: 'rejected_application_error', goodwillPct: 5, summary: 'Foam collapsed, installed at -2°C' },
  { key: 'HIST-04', customerKey: 'ferreteria-levante', sku: 'ACR-1', lotNumber: null, quantity: 60, daysAgo: 70, decisionHours: 72, outcome: 'info_requested', goodwillPct: null, summary: 'Acrylic cracks, no lot number provided' },
  { key: 'HIST-05', customerKey: 'okna-serwis-krakow', sku: 'WINS-FOIL-L', lotNumber: 'L2609-0310', quantity: 12, daysAgo: 66, decisionHours: 18, outcome: 'approved', goodwillPct: null, summary: 'Liquid foil peeling from the frame' },
  { key: 'HIST-06', customerKey: 'construmat-porto', sku: 'FOAM-PRO65-S', lotNumber: 'L2610-0102', quantity: 72, daysAgo: 61, decisionHours: 26, outcome: 'rejected_application_error', goodwillPct: 10, summary: 'Poor adhesion, cans stored at 0°C overnight' },
  { key: 'HIST-07', customerKey: 'budmax-hurt', sku: 'FOAM-STD-S', lotNumber: 'L2610-0145', quantity: 120, daysAgo: 55, decisionHours: 96, outcome: 'closed', goodwillPct: null, summary: 'Uneven foam structure on one pallet' },
  { key: 'HIST-08', customerKey: 'materiale-cluj', sku: 'GUN-PRO', lotNumber: null, quantity: 2, daysAgo: 49, decisionHours: 8, outcome: 'approved', goodwillPct: null, summary: 'Foam gun trigger broken on arrival' },
  { key: 'HIST-09', customerKey: 'ferreteria-levante', sku: 'FOAM-PRO65-S', lotNumber: 'L2610-0187', quantity: 48, daysAgo: 44, decisionHours: 22, outcome: 'rejected_application_error', goodwillPct: 8, summary: 'Foam did not cure, installed at +2°C' },
  { key: 'HIST-10', customerKey: 'okna-serwis-krakow', sku: 'WINS-TAPE-OUT', lotNumber: null, quantity: 20, daysAgo: 38, decisionHours: 40, outcome: 'resolved', goodwillPct: null, summary: 'Window tape adhesive layer missing on a roll' },
  { key: 'HIST-11', customerKey: 'construmat-porto', sku: 'ACR-1', lotNumber: 'L2610-0222', quantity: 24, daysAgo: 31, decisionHours: 34, outcome: 'approved', goodwillPct: null, summary: 'Acrylic separated in the cartridge' },
  { key: 'HIST-12', customerKey: 'budmax-hurt', sku: 'FOAM-STD-S', lotNumber: 'L2610-0260', quantity: 96, daysAgo: 25, decisionHours: 16, outcome: 'rejected_application_error', goodwillPct: 5, summary: 'Foam shrinkage, installed at -4°C' },
  { key: 'HIST-13', customerKey: 'materiale-cluj', sku: 'SIL-SAN-1', lotNumber: 'L2610-0281', quantity: 36, daysAgo: 19, decisionHours: 28, outcome: 'closed', goodwillPct: null, summary: 'Mould on sanitary silicone after a month' },
  { key: 'HIST-14', customerKey: 'ferreteria-levante', sku: 'FOAM-ADH-1', lotNumber: 'L2610-0299', quantity: 24, daysAgo: 13, decisionHours: 12, outcome: 'approved', goodwillPct: null, summary: 'Adhesive foam leaking from the valve' },
  { key: 'HIST-15', customerKey: 'okna-serwis-krakow', sku: 'FOAM-PRO65-S', lotNumber: 'L2611-0120', quantity: 24, daysAgo: 8, decisionHours: 10, outcome: 'rejected_application_error', goodwillPct: 8, summary: 'Foam did not expand, installed at -5°C' },
]
