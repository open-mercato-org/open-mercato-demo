import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import { withAtomicFlush } from '@open-mercato/shared/lib/commands/flush'
import { findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { ProspectTeamConnection } from '../data/entities'
import { nameCompanyKey, profileUrlKey, type MatchablePerson } from './connectionMatcher'

export async function matchConnectionsToPerson(
  em: EntityManager,
  scope: { tenantId: string; organizationId: string },
  person: MatchablePerson,
): Promise<ProspectTeamConnection[]> {
  const urlKey = profileUrlKey(person.profileUrl)
  const nameKeys = person.companyNames
    .map((company) => nameCompanyKey(person.fullName, company))
    .filter((key): key is string => typeof key === 'string')
  const conditions: Array<Record<string, unknown>> = []
  if (urlKey) conditions.push({ profileUrlKey: urlKey })
  if (nameKeys.length > 0) conditions.push({ nameCompanyKey: { $in: nameKeys } })
  if (conditions.length === 0) return []
  const candidates = await findWithDecryption(
    em,
    ProspectTeamConnection,
    {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      customerPersonId: null,
      deletedAt: null,
      $or: conditions,
    } as FilterQuery<ProspectTeamConnection>,
    {},
    scope,
  )
  const matched = candidates.filter((connection) => {
    if (urlKey && connection.profileUrlKey === urlKey) return true
    if (connection.profileUrlKey && urlKey && connection.profileUrlKey !== urlKey) return false
    return connection.nameCompanyKey ? nameKeys.includes(connection.nameCompanyKey) : false
  })
  if (matched.length === 0) return []
  await withAtomicFlush(
    em,
    [
      () => {
        const now = new Date()
        for (const connection of matched) {
          connection.customerPersonId = person.personId
          connection.matchedAt = now
        }
      },
    ],
    { transaction: true, label: 'prospects.connections.match' },
  )
  return matched
}
