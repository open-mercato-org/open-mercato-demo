import { AGENT_BUDGETS } from '../data/constants'
import { companyScoutResultSchema, type ScoutCompany } from '../data/validators'
import { isAllowedSourceUrl, isHttpUrl, normalizeDomain } from './urls'

export type ScoutCandidate = {
  name: string
  domain: string | null
  websiteUrl: string | null
  country: string | null
  industry: string | null
  headcount: number | null
  whyItFits: string
  sourceUrl: string
  sourceCount: number
}

export type ScoutSanitizeResult = {
  candidates: ScoutCandidate[]
  dropped: Array<{ name: string; reason: 'duplicate' | 'excluded' | 'no_allowed_source' | 'denied_domain' }>
}

function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase()
}

export function parseScoutResult(raw: unknown): ScoutCompany[] {
  const parsed = companyScoutResultSchema.safeParse(raw ?? {})
  return parsed.success ? parsed.data.companies : []
}

export function sanitizeScoutCompanies(
  companies: readonly ScoutCompany[],
  exclusion: { domains: readonly string[]; names: readonly string[] },
  limit: number = AGENT_BUDGETS.scout.maxCompanies,
): ScoutSanitizeResult {
  const excludedDomains = new Set(exclusion.domains.map((domain) => normalizeDomain(domain)).filter((domain): domain is string => !!domain))
  const excludedNames = new Set(exclusion.names.map((name) => normalizeName(name)))
  const seenDomains = new Set<string>()
  const seenNames = new Set<string>()
  const candidates: ScoutCandidate[] = []
  const dropped: ScoutSanitizeResult['dropped'] = []
  for (const company of companies) {
    const name = company.name.trim()
    const websiteUrl = isHttpUrl(company.websiteUrl) ? company.websiteUrl.trim() : null
    const domain = normalizeDomain(company.domain) ?? normalizeDomain(websiteUrl)
    if (domain && !isAllowedSourceUrl(`https://${domain}`)) {
      dropped.push({ name, reason: 'denied_domain' })
      continue
    }
    const allowedSources = company.sources.filter((source) => isAllowedSourceUrl(source.url))
    if (allowedSources.length === 0) {
      dropped.push({ name, reason: 'no_allowed_source' })
      continue
    }
    const nameKey = normalizeName(name)
    if ((domain && excludedDomains.has(domain)) || excludedNames.has(nameKey)) {
      dropped.push({ name, reason: 'excluded' })
      continue
    }
    if ((domain && seenDomains.has(domain)) || seenNames.has(nameKey)) {
      dropped.push({ name, reason: 'duplicate' })
      continue
    }
    if (candidates.length >= limit) break
    if (domain) seenDomains.add(domain)
    seenNames.add(nameKey)
    const country = company.country && /^[A-Za-z]{2}$/.test(company.country.trim()) ? company.country.trim().toUpperCase() : null
    candidates.push({
      name,
      domain,
      websiteUrl: websiteUrl && isAllowedSourceUrl(websiteUrl) ? websiteUrl : null,
      country,
      industry: company.industry?.trim() || null,
      headcount: company.headcountEstimate ?? null,
      whyItFits: company.whyItFits.trim(),
      sourceUrl: allowedSources[0].url.trim(),
      sourceCount: allowedSources.length,
    })
  }
  return { candidates, dropped }
}
