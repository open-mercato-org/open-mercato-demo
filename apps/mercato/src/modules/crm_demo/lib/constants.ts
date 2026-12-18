export const CRM_DEMO_PIPELINE_NAME = 'Roofing sales'

export const STAGE_KEYS = ['new', 'drafts', 'sent'] as const
export type StageKey = (typeof STAGE_KEYS)[number]

export const STAGE_LABELS: Record<StageKey, string> = {
  new: 'New requests',
  drafts: 'Drafts ready',
  sent: 'Quotes sent',
}

export const STAGE_ICONS: Record<StageKey, string> = {
  new: 'inbox',
  drafts: 'file-pen-line',
  sent: 'send',
}

export const ORDER_STEPS = [
  { key: 'read', label: 'Reading email', durationMs: 1200 },
  { key: 'extract', label: 'Extracting details', durationMs: 1400 },
  { key: 'verify', label: 'Checking details', durationMs: 1100 },
  { key: 'price', label: 'Calculating price', durationMs: 1300 },
  { key: 'prepare', label: 'Preparing quote', durationMs: 1200 },
  { key: 'write', label: 'Writing reply', durationMs: 1700 },
  { key: 'attach', label: 'Attaching PDF', durationMs: 1100 },
  { key: 'draft', label: 'Draft ready', durationMs: 0 },
  { key: 'sent', label: 'Quote sent', durationMs: 0 },
] as const

export type OrderStepKey = (typeof ORDER_STEPS)[number]['key'] | 'waiting'

export const PROCESSING_STEPS: readonly OrderStepKey[] = ['read', 'extract', 'verify', 'price', 'prepare', 'write', 'attach']

export const TOTAL_PROCESSING_MS = ORDER_STEPS.reduce((sum, step) => sum + step.durationMs, 0)

export function stepIndex(step: string): number {
  return ORDER_STEPS.findIndex((entry) => entry.key === step)
}

export function stepLabel(step: string): string {
  if (step === 'waiting') return 'Waiting for details'
  return ORDER_STEPS.find((entry) => entry.key === step)?.label ?? step
}

export function stageForStep(step: string): StageKey {
  if (step === 'sent') return 'sent'
  if (step === 'draft') return 'drafts'
  return 'new'
}

export const PANEL_PRODUCTS = ['Standing seam steel', 'Trapezoidal steel', 'Insulated sandwich panel'] as const
export const PANEL_CODES = ['SEAM', 'TRAP', 'INSUL'] as const
export type PanelIndex = 0 | 1 | 2

export const FIRST_ORDER_NUMBER = 1048
export const DEFAULT_CURRENCY = 'EUR'
export const PRIORITY_DRAFT_THRESHOLD = 5000
export const SALES_REP = { name: 'Alex Morgan', firstName: 'Alex' }

export type CustomerPoolEntry = { company: string; contact: string; project: string }

export const CUSTOMER_POOL: readonly CustomerPoolEntry[] = [
  ['Alder Construction', 'Anna Meyer', 'Riverside Yard'],
  ['Beacon Works', 'Liam Brooks', 'Dock House'],
  ['Cedar Projects', 'Nora Adams', 'Willow Park'],
  ['Haven Build', 'Mateo Silva', 'Canal Yard'],
  ['Atlas Structures', 'Julia Reed', 'East Depot'],
  ['Forge Partners', 'Jonas Weber', 'Forge Hall'],
  ['Polder Homes', 'Mila Smit', 'Birch Lane'],
  ['Oakline Group', 'Ruben Peters', 'West Quay'],
  ['Stonebridge', 'Alice Bell', 'Mill Court'],
  ['Dune Engineering', 'Felix Hart', 'Dune House'],
  ['Aster Steel', 'Emma Vos', 'Garden Hall'],
  ['Praxis Build', 'Kai Nielsen', 'Orchard Row'],
  ['Harbour Projects', 'Sophie Lane', 'Dock Eleven'],
  ['Timberfield', 'Oscar Fox', 'Oak House'],
  ['Vela Homes', 'Laura Martin', 'Lake Point'],
  ['Granite Works', 'Marco Riva', 'South Depot'],
  ['Linden Group', 'Zoe White', 'Linden Yard'],
  ['Brook Builders', 'Mark Chen', 'Brook Farm'],
  ['Ember Steel', 'Linda Berg', 'Canal Gate'],
  ['Canopy Build', 'Leo Foster', 'Maple Court'],
  ['Birch Projects', 'Sarah Cook', 'Park West'],
  ['Truss Studio', 'Nick Bauer', 'Station Yard'],
  ['Element Works', 'Alina Novak', 'Clock Hall'],
  ['Deltawood', 'Hugo King', 'Warehouse B'],
  ['Cornerstone', 'Maya Ali', 'Market Row'],
  ['Fairway Build', 'Lucas Meyer', 'North Mill'],
  ['Pinecrest', 'Sara Young', 'Elm Gardens'],
  ['Raven Steel', 'Thomas Wood', 'Pier Nine'],
  ['Maple Homes', 'Iris Jacobs', 'Bell House'],
  ['Axis Contractors', 'Chris Moss', 'Axis Depot'],
  ['Silva Projects', 'Chloe Ross', 'Yard Three'],
  ['Riverstone', 'Amir Saleh', 'Park Gate'],
  ['Vantage Build', 'Leah Blake', 'Lot Twelve'],
  ['Copperline', 'Jack Gray', 'Long Barn'],
  ['Bayview Group', 'Elena Rossi', 'Bay Court'],
  ['Flint Structures', 'Julian Wolf', 'Flint Lodge'],
  ['Willow Works', 'Ellen Brown', 'Cliff House'],
  ['Summerview', 'Caleb Scott', 'Union Yard'],
  ['Eastbank Build', 'Olivia Green', 'East Wharf'],
  ['Brickline', 'Noah Park', 'Old Dairy'],
  ['Bridgefield', 'Lucy Hill', 'Vale Works'],
  ['Elmwood Group', 'Louis Moreau', 'Elm Park'],
  ['Slate Projects', 'Hana Lee', 'Slate Hall'],
  ['Nordic Frame', 'Erik Holm', 'Rail Shed'],
  ['Orchard Homes', 'Laura Cruz', 'Alpine Row'],
  ['Vista Works', 'Ethan Shaw', 'Tower Annex'],
  ['Ridgemark', 'Maria Costa', 'Orion Yard'],
  ['Cobalt Building', 'Joshua Bond', 'Jetty Hall'],
  ['Westport Steel', 'Clara Jensen', 'Depot Six'],
  ['Terra Projects', 'Daniel Price', 'West Mills'],
].map(([company, contact, project]) => ({ company, contact, project }))

export function contactEmailFor(company: string, contact: string): string {
  return `${contact.split(' ')[0]}@${company.split(' ')[0]}.example`.toLowerCase()
}

export const GENERATED_REQUEST = { panel: 0 as PanelIndex, areaM2: 240, pitchDeg: 35, ridgeM: 12, city: 'Utrecht' }

export type SeedDeal = {
  key: string
  company: string
  contact: string
  email: string
  subject: string
  receivedLabel: string
  stage: StageKey
  panel: PanelIndex
  areaM2: number | null
  pitchDeg: number | null
  ridgeM: number
  city: string
  site: string
  quoteNumber: string
}

export const SEED_DEALS: readonly SeedDeal[] = [
  { key: 'northline', company: 'Northline Homes', contact: 'Oliver Grant', email: 'oliver@northline.example', subject: 'Standing seam for two villas', receivedLabel: '12 min', stage: 'new', panel: 0, areaM2: 320, pitchDeg: null, ridgeM: 24, city: 'Haarlem', site: 'the two villas', quoteNumber: 'Q-1047' },
  { key: 'forma', company: 'Forma Studio', contact: 'Eva Janssen', email: 'eva@forma.example', subject: 'Insulated panels for a workshop', receivedLabel: '36 min', stage: 'new', panel: 2, areaM2: null, pitchDeg: 20, ridgeM: 10, city: 'Delft', site: 'the workshop', quoteNumber: 'Q-1046' },
  { key: 'summit', company: 'Summit Works', contact: 'Lucas Voss', email: 'lucas@summit.example', subject: 'Warehouse roof replacement', receivedLabel: '8 min', stage: 'drafts', panel: 1, areaM2: 480, pitchDeg: 12, ridgeM: 30, city: 'Rotterdam', site: 'the warehouse', quoteNumber: 'Q-1045' },
  { key: 'fieldstone', company: 'Fieldstone Build', contact: 'Sofia Becker', email: 'sofia@fieldstone.example', subject: 'Steel roof for a garden office', receivedLabel: '1 hr', stage: 'drafts', panel: 0, areaM2: 84, pitchDeg: 38, ridgeM: 8, city: 'Leiden', site: 'the garden office', quoteNumber: 'Q-1044' },
  { key: 'meridian', company: 'Meridian Group', contact: 'Hugo Visser', email: 'hugo@meridian.example', subject: 'Depot extension in Breda', receivedLabel: '24 min', stage: 'sent', panel: 2, areaM2: 360, pitchDeg: 18, ridgeM: 16, city: 'Breda', site: 'the depot extension', quoteNumber: 'Q-1043' },
  { key: 'arc', company: 'Arc Projects', contact: 'Mia Klein', email: 'mia@arc.example', subject: 'Cladding for a new barn roof', receivedLabel: '2 hr', stage: 'sent', panel: 1, areaM2: 160, pitchDeg: 32, ridgeM: 14, city: 'Gouda', site: 'the barn', quoteNumber: 'Q-1042' },
]
