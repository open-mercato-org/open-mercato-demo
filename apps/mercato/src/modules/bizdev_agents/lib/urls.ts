import { LINKEDIN_DENY_DOMAINS } from '../data/constants'

export function hostOf(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null
  try {
    const url = new URL(rawUrl.trim())
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    return url.hostname.toLowerCase()
  } catch {
    return null
  }
}

export function isHttpUrl(rawUrl: string | null | undefined): rawUrl is string {
  return hostOf(rawUrl) !== null
}

function matchesDomain(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`)
}

export function isDeniedHost(host: string, denyDomains: readonly string[] = LINKEDIN_DENY_DOMAINS): boolean {
  const normalized = host.toLowerCase()
  return denyDomains.some((domain) => matchesDomain(normalized, domain.toLowerCase()))
}

export function isAllowedSourceUrl(rawUrl: string | null | undefined, denyDomains: readonly string[] = LINKEDIN_DENY_DOMAINS): boolean {
  const host = hostOf(rawUrl)
  return host !== null && !isDeniedHost(host, denyDomains)
}

export function normalizeDomain(value: string | null | undefined): string | null {
  if (!value) return null
  const trimmed = value.trim().toLowerCase()
  if (!trimmed) return null
  const withScheme = /^https?:\/\//.test(trimmed) ? trimmed : `https://${trimmed}`
  const host = hostOf(withScheme)
  if (!host) return null
  const bare = host.replace(/^www\./, '')
  return bare.includes('.') ? bare : null
}

export const AGGREGATOR_DOMAINS = [
  'crunchbase.com',
  'zoominfo.com',
  'owler.com',
  'rocketreach.co',
  'apollo.io',
  'dnb.com',
  'craft.co',
  'growjo.com',
  'cbinsights.com',
  'pitchbook.com',
  'signalhire.com',
  'lusha.com',
  'theorg.com',
  'wikipedia.org',
] as const

export function isAggregatorUrl(rawUrl: string | null | undefined): boolean {
  const host = hostOf(rawUrl)
  return host !== null && AGGREGATOR_DOMAINS.some((domain) => matchesDomain(host, domain))
}
