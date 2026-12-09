import type { ClaimEvidence, GateRuleResult } from '../../../data/validators'

const CLAIM_DETAIL_PATH = /^\/backend\/warranty_claims\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i

export function readClaimIdFromPath(path: string | null | undefined): string | null {
  if (!path) return null
  const match = CLAIM_DETAIL_PATH.exec(path.split('?')[0] ?? '')
  return match ? match[1].toLowerCase() : null
}

export function isNavigableSourceRef(ref: string): boolean {
  return ref.startsWith('/backend/') || ref.startsWith('/api/attachments/')
}

export type EvidenceRow = { key: string; labelKey: string; fallback: string; value: string }

export function buildEvidenceRows(evidence: ClaimEvidence): EvidenceRow[] {
  const rows: EvidenceRow[] = [
    { key: 'sku', labelKey: 'selena_demo.claimInsight.evidence.sku', fallback: 'SKU', value: evidence.sku },
    { key: 'lot', labelKey: 'selena_demo.claimInsight.evidence.lot', fallback: 'Lot', value: evidence.lotNumber ?? '—' },
    {
      key: 'installation',
      labelKey: 'selena_demo.claimInsight.evidence.installation',
      fallback: 'Installation',
      value: [evidence.installationCity, evidence.installationDate].filter(Boolean).join(', ') || '—',
    },
    {
      key: 'ambient',
      labelKey: 'selena_demo.claimInsight.evidence.ambient',
      fallback: 'Ambient temperature',
      value: evidence.ambientTempC === null ? '—' : `${evidence.ambientTempC} °C`,
    },
    {
      key: 'range',
      labelKey: 'selena_demo.claimInsight.evidence.range',
      fallback: 'Product range',
      value: `${evidence.productTempRange.minC} … ${evidence.productTempRange.maxC} °C`,
    },
    {
      key: 'value',
      labelKey: 'selena_demo.claimInsight.evidence.value',
      fallback: 'Claim value',
      value: `${evidence.claimValue.amount.toFixed(2)} ${evidence.claimValue.currency}`,
    },
    {
      key: 'lotClaims',
      labelKey: 'selena_demo.claimInsight.evidence.lotClaims',
      fallback: 'Other claims for the lot',
      value: String(evidence.otherClaimsSameLot),
    },
    { key: 'symptoms', labelKey: 'selena_demo.claimInsight.evidence.symptoms', fallback: 'Symptoms', value: evidence.symptoms.join(', ') || '—' },
  ]
  return rows
}

export function firedRuleLabelKey(rule: Pick<GateRuleResult, 'ruleId'>): string {
  return `selena_demo.gate.rules.${rule.ruleId}`
}
