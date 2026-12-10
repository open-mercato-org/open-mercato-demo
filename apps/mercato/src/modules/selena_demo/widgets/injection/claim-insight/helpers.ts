import type { ClaimEvidence, ClaimEvidenceSource, ClaimInsightResponse, GateRuleResult } from '../../../data/validators'
import type { StatusBadgeVariant } from '@open-mercato/ui/primitives/status-badge'
import { humanizeKey } from '../../../components/labels'

const CLAIM_DETAIL_PATH = /^\/backend\/warranty_claims\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i

export function readClaimIdFromPath(path: string | null | undefined): string | null {
  if (!path) return null
  const match = CLAIM_DETAIL_PATH.exec(path.split('?')[0] ?? '')
  return match ? match[1].toLowerCase() : null
}

export function isNavigableSourceRef(ref: string): boolean {
  return ref.startsWith('/backend/') || ref.startsWith('/api/attachments/')
}

export type EvidenceGroup = 'product' | 'conditions' | 'commercial'

export type EvidenceRow = {
  key: string
  labelKey: string
  fallback: string
  value: string
  group: EvidenceGroup
  sourceTypes: string[]
}

export function buildEvidenceRows(evidence: ClaimEvidence): EvidenceRow[] {
  return [
    { key: 'sku', labelKey: 'selena_demo.claimInsight.evidence.sku', fallback: 'SKU', value: evidence.sku, group: 'product', sourceTypes: ['product', 'datasheet'] },
    {
      key: 'lot',
      labelKey: 'selena_demo.claimInsight.evidence.lot',
      fallback: 'Lot',
      value: evidence.lotNumber ?? '—',
      group: 'product',
      sourceTypes: ['lot'],
    },
    {
      key: 'range',
      labelKey: 'selena_demo.claimInsight.evidence.range',
      fallback: 'Product range',
      value: `${evidence.productTempRange.minC} … ${evidence.productTempRange.maxC} °C`,
      group: 'product',
      sourceTypes: ['datasheet', 'product'],
    },
    {
      key: 'lotClaims',
      labelKey: 'selena_demo.claimInsight.evidence.lotClaims',
      fallback: 'Other claims for the lot',
      value: String(evidence.otherClaimsSameLot),
      group: 'product',
      sourceTypes: ['lot'],
    },
    {
      key: 'installation',
      labelKey: 'selena_demo.claimInsight.evidence.installation',
      fallback: 'Installation',
      value: [evidence.installationCity, evidence.installationDate].filter(Boolean).join(', ') || '—',
      group: 'conditions',
      sourceTypes: ['email', 'claim', 'attachment'],
    },
    {
      key: 'ambient',
      labelKey: 'selena_demo.claimInsight.evidence.ambient',
      fallback: 'Ambient temperature',
      value: evidence.ambientTempC === null ? '—' : `${evidence.ambientTempC} °C`,
      group: 'conditions',
      sourceTypes: ['weather_mock', 'weather'],
    },
    {
      key: 'value',
      labelKey: 'selena_demo.claimInsight.evidence.value',
      fallback: 'Claim value',
      value: formatMoney(evidence.claimValue),
      group: 'commercial',
      sourceTypes: ['invoice'],
    },
  ]
}

export const EVIDENCE_GROUPS: ReadonlyArray<{ key: EvidenceGroup; labelKey: string; fallback: string }> = [
  { key: 'product', labelKey: 'selena_demo.claimInsight.evidence.groups.product', fallback: 'Product and lot' },
  { key: 'conditions', labelKey: 'selena_demo.claimInsight.evidence.groups.conditions', fallback: 'Installation conditions' },
  { key: 'commercial', labelKey: 'selena_demo.claimInsight.evidence.groups.commercial', fallback: 'Commercial' },
]

export function formatMoney(money: { amount: number; currency: string }): string {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency: money.currency }).format(money.amount)
  } catch {
    return `${money.amount.toFixed(2)} ${money.currency}`
  }
}

export function findRowSource(row: EvidenceRow, sources: readonly ClaimEvidenceSource[]): ClaimEvidenceSource | null {
  for (const type of row.sourceTypes) {
    const match = sources.find((source) => source.type.toLowerCase() === type)
    if (match) return match
  }
  return null
}

export function displaySourceRef(type: string, ref: string): string {
  return type === 'weather_mock' ? ref.replace(/^[^:]*:\s*/, '') : ref
}

export function humanizeMissingItem(item: string): string {
  return /^[a-z0-9_.]+$/i.test(item) && !item.includes(' ') ? humanizeKey(item) : item
}

export function firedRuleLabelKey(rule: Pick<GateRuleResult, 'ruleId'>): string {
  return `selena_demo.gate.rules.${rule.ruleId}`
}

export function stripRuleCodePrefix(label: string): string {
  return label.replace(/^\s*R\d+\s*[:.\-–]\s*/i, '')
}

const RULE_EFFECT_VARIANT: Record<GateRuleResult['effect'], StatusBadgeVariant> = {
  reject: 'error',
  quality_manager: 'warning',
  technical_advisor: 'warning',
  human: 'warning',
  hold_close: 'warning',
  auto_allowed: 'success',
}

export function ruleEffectVariant(effect: GateRuleResult['effect']): StatusBadgeVariant {
  return RULE_EFFECT_VARIANT[effect] ?? 'neutral'
}

export type MilestoneState = 'reached' | 'current' | 'waiting' | 'pending' | 'failed'

const HUMAN_KINDS: ReadonlySet<NextStepKind> = new Set<NextStepKind>([
  'advisor',
  'quality_manager',
  'manual_review',
  'remedy_review',
  'reply_approval',
  'lot_alert',
  'person',
])

export function milestoneStates(insight: Pick<ClaimInsightResponse, 'milestones' | 'workflow' | 'replyStatus'>): MilestoneState[] {
  const status = (insight.workflow?.status ?? '').toUpperCase()
  const nextIndex = insight.milestones.findIndex((milestone) => !milestone.reached)
  const waitingForPerson = HUMAN_KINDS.has(resolveNextStepKind(insight))
  return insight.milestones.map((milestone, index) => {
    if (milestone.reached) return 'reached'
    if (index !== nextIndex || !insight.workflow || status === 'COMPLETED' || status === 'CANCELLED') return 'pending'
    if (status === 'FAILED') return 'failed'
    return waitingForPerson ? 'waiting' : 'current'
  })
}

export type NextStepKind =
  | 'not_started'
  | 'agents'
  | 'advisor'
  | 'quality_manager'
  | 'manual_review'
  | 'remedy_review'
  | 'reply_approval'
  | 'lot_alert'
  | 'person'
  | 'completed'
  | 'cancelled'
  | 'failed'

export type NextStepTone = 'info' | 'warning' | 'success' | 'error'

const STEP_KIND: Record<string, NextStepKind> = {
  advisor_review: 'advisor',
  qm_review: 'quality_manager',
  manual_review: 'manual_review',
  remedy_qm_review: 'remedy_review',
  await_qa: 'lot_alert',
}

const STEP_AGENT: Record<string, string> = {
  analysis: 'claim_researcher',
  decide: 'claim_decider',
  communicate: 'claim_communicator',
}

export type NextStep = { kind: NextStepKind; tone: NextStepTone; agentId: string | null; href: string | null }

const KIND_TONE: Record<NextStepKind, NextStepTone> = {
  not_started: 'info',
  agents: 'info',
  advisor: 'warning',
  quality_manager: 'warning',
  manual_review: 'warning',
  remedy_review: 'warning',
  reply_approval: 'warning',
  lot_alert: 'warning',
  person: 'warning',
  completed: 'success',
  cancelled: 'info',
  failed: 'error',
}

const KIND_HREF: Partial<Record<NextStepKind, string>> = {
  advisor: '/backend/work-inbox',
  quality_manager: '/backend/work-inbox',
  manual_review: '/backend/work-inbox',
  remedy_review: '/backend/work-inbox',
  person: '/backend/work-inbox',
  reply_approval: '/backend/caseload',
  lot_alert: '/backend/selena-demo/lot-alerts',
}

function resolveNextStepKind(insight: Pick<ClaimInsightResponse, 'workflow' | 'replyStatus'>): NextStepKind {
  if (!insight.workflow) return 'not_started'
  const status = insight.workflow.status.toUpperCase()
  if (status === 'FAILED') return 'failed'
  if (status === 'COMPLETED') return 'completed'
  if (status === 'CANCELLED') return 'cancelled'
  const stepKind = insight.workflow.currentStepId ? STEP_KIND[insight.workflow.currentStepId] : undefined
  if (stepKind) return stepKind
  if (insight.replyStatus === 'pending') return 'reply_approval'
  if (insight.workflow.currentStepId && STEP_AGENT[insight.workflow.currentStepId]) return 'agents'
  if (status === 'PAUSED') return 'person'
  return 'agents'
}

export function resolveNextStep(insight: Pick<ClaimInsightResponse, 'workflow' | 'replyStatus'>): NextStep {
  const kind = resolveNextStepKind(insight)
  const stepId = insight.workflow?.currentStepId ?? null
  return {
    kind,
    tone: KIND_TONE[kind],
    agentId: kind === 'agents' && stepId ? STEP_AGENT[stepId] ?? null : null,
    href: KIND_HREF[kind] ?? null,
  }
}

export type HeroFact = { key: string; labelKey: string; fallback: string; value: string }

export function buildHeroFacts(insight: Pick<ClaimInsightResponse, 'claimNumber' | 'evidence' | 'email'>): HeroFact[] {
  const facts: HeroFact[] = []
  if (insight.claimNumber) facts.push({ key: 'claim', labelKey: 'selena_demo.claimInsight.hero.claim', fallback: 'Claim', value: insight.claimNumber })
  const evidence = insight.evidence
  if (evidence) {
    facts.push({ key: 'value', labelKey: 'selena_demo.claimInsight.evidence.value', fallback: 'Claim value', value: formatMoney(evidence.claimValue) })
    facts.push({ key: 'sku', labelKey: 'selena_demo.claimInsight.evidence.sku', fallback: 'SKU', value: evidence.sku })
    if (evidence.installationCity) facts.push({ key: 'city', labelKey: 'selena_demo.claimInsight.hero.location', fallback: 'Location', value: evidence.installationCity })
  }
  const language = evidence?.language ?? insight.email?.language ?? null
  if (language) facts.push({ key: 'language', labelKey: 'selena_demo.claimInsight.hero.language', fallback: 'Language', value: language.toUpperCase() })
  return facts
}
