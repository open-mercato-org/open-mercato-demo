import type { StageKey } from './constants'

export type AgentMode = 'scripted' | 'llm'

export type QuoteLine = {
  label: string
  qty: number
  unit: string
  unitPrice: number
  amount: number
}

export type ExtractedRequest = {
  panel: 0 | 1 | 2 | null
  areaM2: number | null
  pitchDeg: number | null
  ridgeM: number | null
  city: string | null
  site: string | null
  question: string | null
}

export type ActivityEntry = {
  step: string
  label: string
  at: string
  detail?: string | null
}

export type OrderCalculation = {
  lines: QuoteLine[]
  net: number
  allowancePct: number
  quantityM2: number
  validityDays: number
  hasKit: boolean
  currency: string
  rulesVersion: number
  breakdown?: Record<string, unknown>
}

export type OrderSummary = {
  id: string
  dealId: string | null
  quoteId: string | null
  orderNumber: number
  kind: 'seed' | 'generated'
  sequenceNo: number
  stage: StageKey
  step: string
  stepLabel: string
  progress: number
  companyName: string
  contactName: string
  contactEmail: string
  project: string
  city: string
  subject: string
  excerpt: string
  receivedLabel: string | null
  missing: string[]
  quoteNumber: string | null
  quoteTotal: number | null
  agentMode: AgentMode
  agentNote: string | null
  draftReadyAt: string | null
  sentAt: string | null
  replyReceivedAt: string | null
  replyReviewedAt: string | null
  hasUnreadReply: boolean
  createdAt: string
  updatedAt: string
}

export type OrderDetail = OrderSummary & {
  inboundBody: string
  extracted: ExtractedRequest | null
  missingRequest: string | null
  activity: ActivityEntry[]
  calculation: OrderCalculation | null
  rulesVersion: number | null
  draftSubject: string | null
  draftBody: string | null
  sentSubject: string | null
  sentBody: string | null
  replyBody: string | null
  quoteCreatedAt: string | null
}

export type DemoCounters = {
  quotesCreated: number
  processing: number
  draftsReady: number
  sent: number
}

export type DemoState = {
  paused: boolean
  agentMode: AgentMode
  pipelineId: string | null
  stageIds: Partial<Record<StageKey, string>>
  rulesVersion: number
  priorityView: boolean
  workflowDraftId: string | null
  llmAvailable: boolean
  counters: DemoCounters
  orders: OrderSummary[]
  serverTime: string
}
