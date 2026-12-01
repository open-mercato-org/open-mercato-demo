import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import type { CommandBus, CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import {
  CustomerCompanyProfile,
  CustomerEntity,
  CustomerPersonCompanyLink,
  CustomerPersonProfile,
} from '@open-mercato/core/modules/customers/data/entities'
import { normalizeCompanyName, normalizeDomain, parseHeadcount } from './rules'
import { normalizeProfileUrl, type MatchablePerson } from './connectionMatcher'
import { normalizeText } from './scorer'

export type CrmScope = { tenantId: string; organizationId: string }

export type CrmCompany = {
  id: string
  displayName: string | null
  ownerUserId: string | null
  lifecycleStage: string | null
  domain: string | null
  websiteUrl: string | null
  industry: string | null
  headcount: number | null
  isCustomer: boolean
}

export type CrmPerson = {
  id: string
  displayName: string | null
  ownerUserId: string | null
  firstName: string | null
  lastName: string | null
  jobTitle: string | null
  seniority: string | null
  linkedInUrl: string | null
  updatedAt: Date | null
}

const SCAN_PAGE_SIZE = 500
const SCAN_MAX_PAGES = 40

function relationId(value: unknown): string | null {
  if (typeof value === 'string') return value
  if (value && typeof value === 'object' && typeof (value as { id?: unknown }).id === 'string') {
    return (value as { id: string }).id
  }
  return null
}

function scopeWhere(scope: CrmScope) {
  return { tenantId: scope.tenantId, organizationId: scope.organizationId }
}

export async function loadCrmCompanies(em: EntityManager, scope: CrmScope, ids: readonly string[]): Promise<Map<string, CrmCompany>> {
  const unique = Array.from(new Set(ids.filter(Boolean)))
  const result = new Map<string, CrmCompany>()
  if (unique.length === 0) return result
  const entities = await findWithDecryption(
    em,
    CustomerEntity,
    { ...scopeWhere(scope), id: { $in: unique }, kind: 'company', deletedAt: null } as FilterQuery<CustomerEntity>,
    {},
    scope,
  )
  const profiles = await findWithDecryption(
    em,
    CustomerCompanyProfile,
    { ...scopeWhere(scope), entity: { $in: entities.map((entity) => entity.id) } } as FilterQuery<CustomerCompanyProfile>,
    {},
    scope,
  )
  const profileByEntity = new Map<string, CustomerCompanyProfile>()
  for (const profile of profiles) {
    const entityId = relationId(profile.entity)
    if (entityId) profileByEntity.set(entityId, profile)
  }
  for (const entity of entities) {
    const profile = profileByEntity.get(entity.id)
    result.set(entity.id, {
      id: entity.id,
      displayName: entity.displayName ?? null,
      ownerUserId: entity.ownerUserId ?? null,
      lifecycleStage: entity.lifecycleStage ?? null,
      domain: profile?.domain ?? null,
      websiteUrl: profile?.websiteUrl ?? null,
      industry: profile?.industry ?? null,
      headcount: parseHeadcount(profile?.sizeBucket ?? null),
      isCustomer: (entity.lifecycleStage ?? '').toLowerCase() === 'customer',
    })
  }
  return result
}

export async function loadCrmPeople(em: EntityManager, scope: CrmScope, ids: readonly string[]): Promise<Map<string, CrmPerson>> {
  const unique = Array.from(new Set(ids.filter(Boolean)))
  const result = new Map<string, CrmPerson>()
  if (unique.length === 0) return result
  const entities = await findWithDecryption(
    em,
    CustomerEntity,
    { ...scopeWhere(scope), id: { $in: unique }, kind: 'person', deletedAt: null } as FilterQuery<CustomerEntity>,
    {},
    scope,
  )
  const profiles = await findWithDecryption(
    em,
    CustomerPersonProfile,
    { ...scopeWhere(scope), entity: { $in: entities.map((entity) => entity.id) } } as FilterQuery<CustomerPersonProfile>,
    {},
    scope,
  )
  const profileByEntity = new Map<string, CustomerPersonProfile>()
  for (const profile of profiles) {
    const entityId = relationId(profile.entity)
    if (entityId) profileByEntity.set(entityId, profile)
  }
  for (const entity of entities) {
    const profile = profileByEntity.get(entity.id)
    result.set(entity.id, {
      id: entity.id,
      displayName: entity.displayName ?? null,
      ownerUserId: entity.ownerUserId ?? null,
      firstName: profile?.firstName ?? null,
      lastName: profile?.lastName ?? null,
      jobTitle: profile?.jobTitle ?? null,
      seniority: profile?.seniority ?? null,
      linkedInUrl: profile?.linkedInUrl ?? null,
      updatedAt: entity.updatedAt ?? null,
    })
  }
  return result
}

export type CompanyMatchIndex = {
  byDomain: Map<string, { id: string; displayName: string | null }>
  byName: Map<string, { id: string; displayName: string | null }>
}

export async function buildCompanyMatchIndex(em: EntityManager, scope: CrmScope): Promise<CompanyMatchIndex> {
  const byDomain = new Map<string, { id: string; displayName: string | null }>()
  const byName = new Map<string, { id: string; displayName: string | null }>()
  for (let page = 0; page < SCAN_MAX_PAGES; page += 1) {
    const entities = await findWithDecryption(
      em,
      CustomerEntity,
      { ...scopeWhere(scope), kind: 'company', deletedAt: null } as FilterQuery<CustomerEntity>,
      { orderBy: { createdAt: 'asc', id: 'asc' }, limit: SCAN_PAGE_SIZE, offset: page * SCAN_PAGE_SIZE },
      scope,
    )
    if (entities.length === 0) break
    const profiles = await findWithDecryption(
      em,
      CustomerCompanyProfile,
      { ...scopeWhere(scope), entity: { $in: entities.map((entity) => entity.id) } } as FilterQuery<CustomerCompanyProfile>,
      {},
      scope,
    )
    const profileByEntity = new Map<string, CustomerCompanyProfile>()
    for (const profile of profiles) {
      const entityId = relationId(profile.entity)
      if (entityId) profileByEntity.set(entityId, profile)
    }
    for (const entity of entities) {
      const card = { id: entity.id, displayName: entity.displayName ?? null }
      const profile = profileByEntity.get(entity.id)
      const domain = normalizeDomain(profile?.domain ?? null) ?? normalizeDomain(profile?.websiteUrl ?? null)
      if (domain && !byDomain.has(domain)) byDomain.set(domain, card)
      const name = normalizeCompanyName(entity.displayName)
      if (name && !byName.has(name)) byName.set(name, card)
    }
    if (entities.length < SCAN_PAGE_SIZE) break
  }
  return { byDomain, byName }
}

export function matchCompany(
  index: CompanyMatchIndex,
  candidate: { name: string; domain: string | null; websiteUrl?: string | null },
): { id: string; displayName: string | null; matchedBy: 'domain' | 'name' } | null {
  const domain = normalizeDomain(candidate.domain) ?? normalizeDomain(candidate.websiteUrl ?? null)
  if (domain) {
    const found = index.byDomain.get(domain)
    if (found) return { ...found, matchedBy: 'domain' }
  }
  const name = normalizeCompanyName(candidate.name)
  const byName = name ? index.byName.get(name) : undefined
  return byName ? { ...byName, matchedBy: 'name' } : null
}

export async function listCompanyPersonIds(em: EntityManager, scope: CrmScope, companyId: string): Promise<string[]> {
  const links = await findWithDecryption(
    em,
    CustomerPersonCompanyLink,
    { ...scopeWhere(scope), company: companyId, deletedAt: null } as FilterQuery<CustomerPersonCompanyLink>,
    {},
    scope,
  )
  const ids = new Set<string>()
  for (const link of links) {
    const personId = relationId(link.person)
    if (personId) ids.add(personId)
  }
  const legacyProfiles = await findWithDecryption(
    em,
    CustomerPersonProfile,
    { ...scopeWhere(scope), company: companyId } as FilterQuery<CustomerPersonProfile>,
    {},
    scope,
  )
  for (const profile of legacyProfiles) {
    const personId = relationId(profile.entity)
    if (personId) ids.add(personId)
  }
  return Array.from(ids)
}

export async function isPersonLinkedToCompany(
  em: EntityManager,
  scope: CrmScope,
  personId: string,
  companyId: string,
): Promise<boolean> {
  const ids = await listCompanyPersonIds(em, scope, companyId)
  return ids.includes(personId)
}

function fullNameOf(person: Pick<CrmPerson, 'firstName' | 'lastName' | 'displayName'>): string {
  const composed = `${person.firstName ?? ''} ${person.lastName ?? ''}`.trim()
  return composed || person.displayName || ''
}

export async function findPersonForSeat(
  em: EntityManager,
  scope: CrmScope,
  params: { companyId: string; firstName: string; lastName: string; profileUrl: string | null },
): Promise<{ personId: string; matchedBy: 'profile_url' | 'name' } | null> {
  const targetUrl = normalizeProfileUrl(params.profileUrl)
  const targetName = normalizeText(`${params.firstName} ${params.lastName}`)
  const companyPeople = await loadCrmPeople(em, scope, await listCompanyPersonIds(em, scope, params.companyId))
  if (targetUrl) {
    for (const person of companyPeople.values()) {
      if (normalizeProfileUrl(person.linkedInUrl) === targetUrl) return { personId: person.id, matchedBy: 'profile_url' }
    }
    const orgMatch = await scanPeople(em, scope, (person) => normalizeProfileUrl(person.linkedInUrl) === targetUrl)
    if (orgMatch) return { personId: orgMatch.id, matchedBy: 'profile_url' }
  }
  for (const person of companyPeople.values()) {
    if (targetName && normalizeText(fullNameOf(person)) === targetName) return { personId: person.id, matchedBy: 'name' }
  }
  return null
}

async function scanPeople(
  em: EntityManager,
  scope: CrmScope,
  predicate: (person: CrmPerson) => boolean,
): Promise<CrmPerson | null> {
  for (let page = 0; page < SCAN_MAX_PAGES; page += 1) {
    const profiles = await findWithDecryption(
      em,
      CustomerPersonProfile,
      { ...scopeWhere(scope), linkedInUrl: { $ne: null } } as FilterQuery<CustomerPersonProfile>,
      { orderBy: { createdAt: 'asc', id: 'asc' }, limit: SCAN_PAGE_SIZE, offset: page * SCAN_PAGE_SIZE },
      scope,
    )
    if (profiles.length === 0) break
    for (const profile of profiles) {
      const personId = relationId(profile.entity)
      if (!personId) continue
      const candidate: CrmPerson = {
        id: personId,
        displayName: null,
        ownerUserId: null,
        firstName: profile.firstName ?? null,
        lastName: profile.lastName ?? null,
        jobTitle: profile.jobTitle ?? null,
        seniority: profile.seniority ?? null,
        linkedInUrl: profile.linkedInUrl ?? null,
        updatedAt: null,
      }
      if (predicate(candidate)) {
        const live = await loadCrmPeople(em, scope, [personId])
        if (live.has(personId)) return live.get(personId) ?? null
      }
    }
    if (profiles.length < SCAN_PAGE_SIZE) break
  }
  return null
}

export async function loadMatchablePeople(
  em: EntityManager,
  scope: CrmScope,
  personIds?: readonly string[],
): Promise<MatchablePerson[]> {
  const people: MatchablePerson[] = []
  const collect = async (entities: CustomerEntity[]) => {
    if (entities.length === 0) return
    const ids = entities.map((entity) => entity.id)
    const profiles = await findWithDecryption(
      em,
      CustomerPersonProfile,
      { ...scopeWhere(scope), entity: { $in: ids } } as FilterQuery<CustomerPersonProfile>,
      {},
      scope,
    )
    const links = await findWithDecryption(
      em,
      CustomerPersonCompanyLink,
      { ...scopeWhere(scope), person: { $in: ids }, deletedAt: null } as FilterQuery<CustomerPersonCompanyLink>,
      {},
      scope,
    )
    const companyIdsByPerson = new Map<string, Set<string>>()
    const addCompany = (personId: string | null, companyId: string | null) => {
      if (!personId || !companyId) return
      const set = companyIdsByPerson.get(personId) ?? new Set<string>()
      set.add(companyId)
      companyIdsByPerson.set(personId, set)
    }
    for (const link of links) addCompany(relationId(link.person), relationId(link.company))
    for (const profile of profiles) addCompany(relationId(profile.entity), relationId(profile.company))
    const allCompanyIds = Array.from(new Set(Array.from(companyIdsByPerson.values()).flatMap((set) => Array.from(set))))
    const companies = await loadCrmCompanies(em, scope, allCompanyIds)
    const profileByEntity = new Map<string, CustomerPersonProfile>()
    for (const profile of profiles) {
      const entityId = relationId(profile.entity)
      if (entityId) profileByEntity.set(entityId, profile)
    }
    for (const entity of entities) {
      const profile = profileByEntity.get(entity.id)
      const companyNames = Array.from(companyIdsByPerson.get(entity.id) ?? [])
        .map((companyId) => companies.get(companyId)?.displayName ?? null)
        .filter((name): name is string => typeof name === 'string' && name.length > 0)
      people.push({
        personId: entity.id,
        fullName: fullNameOf({
          firstName: profile?.firstName ?? null,
          lastName: profile?.lastName ?? null,
          displayName: entity.displayName ?? null,
        }),
        companyNames,
        profileUrl: profile?.linkedInUrl ?? null,
      })
    }
  }
  if (personIds) {
    const unique = Array.from(new Set(personIds))
    if (unique.length === 0) return people
    const entities = await findWithDecryption(
      em,
      CustomerEntity,
      { ...scopeWhere(scope), id: { $in: unique }, kind: 'person', deletedAt: null } as FilterQuery<CustomerEntity>,
      {},
      scope,
    )
    await collect(entities)
    return people
  }
  for (let page = 0; page < SCAN_MAX_PAGES; page += 1) {
    const entities = await findWithDecryption(
      em,
      CustomerEntity,
      { ...scopeWhere(scope), kind: 'person', deletedAt: null } as FilterQuery<CustomerEntity>,
      { orderBy: { createdAt: 'asc', id: 'asc' }, limit: SCAN_PAGE_SIZE, offset: page * SCAN_PAGE_SIZE },
      scope,
    )
    await collect(entities)
    if (entities.length < SCAN_PAGE_SIZE) break
  }
  return people
}

export function nestedCommandContext(ctx: CommandRuntimeContext): CommandRuntimeContext {
  return { ...ctx, request: undefined }
}

async function runCrmCommand<TInput, TResult>(
  ctx: CommandRuntimeContext,
  commandId: string,
  input: TInput,
): Promise<TResult> {
  const commandBus = ctx.container.resolve('commandBus') as CommandBus
  const { result } = await commandBus.execute<TInput, TResult>(commandId, { input, ctx: nestedCommandContext(ctx) })
  return result
}

export async function createCrmCompany(
  ctx: CommandRuntimeContext,
  scope: CrmScope,
  input: {
    name: string
    domain: string | null
    websiteUrl: string | null
    industry: string | null
    headcount: number | null
    ownerUserId: string | null
    source: string
  },
): Promise<string> {
  const result = await runCrmCommand<Record<string, unknown>, { entityId: string }>(ctx, 'customers.companies.create', {
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    displayName: input.name,
    ...(input.domain ? { domain: input.domain } : {}),
    ...(input.websiteUrl ? { websiteUrl: input.websiteUrl } : {}),
    ...(input.industry ? { industry: input.industry } : {}),
    ...(input.headcount !== null ? { sizeBucket: String(input.headcount) } : {}),
    ...(input.ownerUserId ? { ownerUserId: input.ownerUserId } : {}),
    source: input.source,
    lifecycleStage: 'prospect',
  })
  return result.entityId
}

export async function updateCrmCompany(
  ctx: CommandRuntimeContext,
  scope: CrmScope,
  companyId: string,
  patch: { industry?: string; sizeBucket?: string },
): Promise<void> {
  if (Object.keys(patch).length === 0) return
  await runCrmCommand(ctx, 'customers.companies.update', {
    id: companyId,
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    ...patch,
  })
}

export async function createCrmPerson(
  ctx: CommandRuntimeContext,
  scope: CrmScope,
  input: {
    firstName: string
    lastName: string
    jobTitle: string | null
    linkedInUrl: string | null
    companyEntityId: string
    ownerUserId: string | null
  },
): Promise<string> {
  const result = await runCrmCommand<Record<string, unknown>, { entityId: string }>(ctx, 'customers.people.create', {
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    firstName: input.firstName,
    lastName: input.lastName,
    displayName: `${input.firstName} ${input.lastName}`.trim(),
    ...(input.jobTitle ? { jobTitle: input.jobTitle } : {}),
    ...(input.linkedInUrl ? { linkedInUrl: input.linkedInUrl } : {}),
    ...(input.ownerUserId ? { ownerUserId: input.ownerUserId } : {}),
    companyEntityId: input.companyEntityId,
    source: 'bizdev',
    lifecycleStage: 'prospect',
  })
  return result.entityId
}

export async function linkCrmPersonToCompany(
  ctx: CommandRuntimeContext,
  scope: CrmScope,
  personId: string,
  companyId: string,
): Promise<void> {
  await runCrmCommand(ctx, 'customers.personCompanyLinks.create', {
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    personEntityId: personId,
    companyEntityId: companyId,
  })
}

export async function setCrmPersonOwner(
  ctx: CommandRuntimeContext,
  scope: CrmScope,
  personId: string,
  ownerUserId: string,
): Promise<void> {
  await runCrmCommand(ctx, 'customers.people.update', {
    id: personId,
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    ownerUserId,
  })
}
