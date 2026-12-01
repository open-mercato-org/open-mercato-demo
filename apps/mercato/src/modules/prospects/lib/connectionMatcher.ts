import { createHash } from 'node:crypto'
import { normalizeText } from './scorer'

export function normalizeProfileUrl(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null
  let candidate = value.trim().toLowerCase()
  if (!candidate) return null
  candidate = candidate.replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
  candidate = candidate.split(/[?#]/)[0] ?? ''
  candidate = candidate.replace(/^(www\.|[a-z]{2}\.)(?=linkedin\.com)/, '').replace(/^www\./, '')
  candidate = candidate.replace(/\/+$/, '')
  return candidate.length > 0 ? candidate : null
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

export function profileUrlKey(value: string | null | undefined): string | null {
  const normalized = normalizeProfileUrl(value)
  return normalized ? sha256(`url:${normalized}`) : null
}

export function nameCompanyKey(fullName: string | null | undefined, companyName: string | null | undefined): string | null {
  const name = normalizeText(fullName)
  const company = normalizeText(companyName)
  if (!name || !company) return null
  return sha256(`nc:${name}|${company}`)
}

export type MatchablePerson = {
  personId: string
  fullName: string | null
  companyNames: string[]
  profileUrl: string | null
}

export type MatchableConnection = {
  fullName: string
  companyName: string | null
  profileUrl: string | null
}

export type ConnectionMatch = { personId: string; matchedBy: 'profile_url' | 'name_company' }

export type PersonIndex = {
  byUrl: Map<string, string>
  byNameCompany: Map<string, string>
}

export function buildPersonIndex(people: readonly MatchablePerson[]): PersonIndex {
  const byUrl = new Map<string, string>()
  const byNameCompany = new Map<string, string>()
  for (const person of people) {
    const urlKey = profileUrlKey(person.profileUrl)
    if (urlKey && !byUrl.has(urlKey)) byUrl.set(urlKey, person.personId)
    for (const company of person.companyNames) {
      const key = nameCompanyKey(person.fullName, company)
      if (key && !byNameCompany.has(key)) byNameCompany.set(key, person.personId)
    }
  }
  return { byUrl, byNameCompany }
}

export function matchConnection(connection: MatchableConnection, index: PersonIndex): ConnectionMatch | null {
  const urlKey = profileUrlKey(connection.profileUrl)
  if (urlKey) {
    const personId = index.byUrl.get(urlKey)
    if (personId) return { personId, matchedBy: 'profile_url' }
  }
  const key = nameCompanyKey(connection.fullName, connection.companyName)
  if (key) {
    const personId = index.byNameCompany.get(key)
    if (personId) return { personId, matchedBy: 'name_company' }
  }
  return null
}
