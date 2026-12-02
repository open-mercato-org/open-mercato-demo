import { randomBytes } from 'node:crypto'
import type { EntityManager } from '@mikro-orm/postgresql'
import type { AwilixContainer } from 'awilix'
import type { CommandBus, CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { findOneWithDecryption, findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { LegalCase, LegalMatter } from '../data/entities'
import { createCaseMatter } from './caseMatters'
import {
  DEMO_CASES,
  DEMO_CASE_REFERENCE,
  DEMO_CLIENTS,
  DEMO_CLIENT_TAGS,
  DEMO_LAWYERS,
  DEMO_MEETINGS,
  DEMO_OFFICE_HOURS,
  contactFullName,
  demoCaseDueAt,
  demoMeetingStart,
  demoSeedTimezone,
  type DemoClient,
  type DemoContact,
  type DemoLawyer,
  type DemoMeeting,
  type DemoOfficeHours,
} from './caseDemoContent'
import { DEMO_AGREEMENTS, type DemoDocument } from './demoContent'
import { createDemoDocument, resolveDemoOwnerUserId } from './demoSeeds'
import type { LegalReviewSeedScope } from './seeds'
import { createLogger } from '@open-mercato/shared/lib/logger'

const logger = createLogger('legal_review').child({ component: 'case-demo-seed' })

export type MeetingParticipant = { userId: string; name: string; email: string; status: string }

/** CRM writes go through the customers commands so records are indexed and evented. */
export type CrmSeedPort = {
  ensureTag(tag: { slug: string; label: string; color: string }): Promise<string>
  findCompanyId(displayName: string): Promise<string | null>
  createCompany(client: DemoClient, tagIds: string[]): Promise<string>
  findPersonId(displayName: string): Promise<string | null>
  createPerson(contact: DemoContact, companyId: string): Promise<string>
  findMeetingId(companyId: string, title: string): Promise<string | null>
  createMeeting(input: {
    companyId: string
    meeting: DemoMeeting
    start: Date
    ownerUserId: string | null
    participants: MeetingParticipant[]
    past: boolean
  }): Promise<string>
}

/** The firm's people: auth users (with a staff profile carrying the job title). */
export type PeopleSeedPort = {
  ensureLawyer(lawyer: DemoLawyer): Promise<string | null>
  /** Ensures the firm's weekly office hours and assigns them to the lawyers' staff profiles; returns the rule set id. */
  ensureOfficeHours(lawyers: DemoLawyer[], officeHours: DemoOfficeHours, timezone: string): Promise<string | null>
}

export type DocumentSeedPort = {
  findDocumentIdByTitle(title: string): Promise<string | null>
  createDocument(ownerUserId: string, demo: DemoDocument): Promise<string>
}

export type LegalCaseDemoPorts = { crm: CrmSeedPort; people: PeopleSeedPort; documents: DocumentSeedPort }

export type LegalCaseDemoSeedResult = {
  seeded: boolean
  caseIds: Record<string, string>
  companyIds: Record<string, string>
  meetingIds: Record<string, string>
  lawyerIds: Record<string, string>
  documentIds: string[]
}

function normalizeName(value: string): string {
  return value.trim().toLowerCase()
}

function buildSeedCommandContext(container: AwilixContainer, scope: LegalReviewSeedScope): CommandRuntimeContext {
  return {
    container,
    auth: null,
    organizationScope: null,
    selectedOrganizationId: scope.organizationId,
    organizationIds: [scope.organizationId],
    systemActor: true,
  }
}

export function createCrmSeedPort(container: AwilixContainer, scope: LegalReviewSeedScope): CrmSeedPort {
  const commandBus = container.resolve<CommandBus>('commandBus')
  const ctx = buildSeedCommandContext(container, scope)
  const readEm = () => container.resolve<EntityManager>('em').fork()
  const scoped = { tenantId: scope.tenantId, organizationId: scope.organizationId }
  const findEntityId = async (kind: 'company' | 'person', displayName: string) => {
    const { CustomerEntity } = await import('@open-mercato/core/modules/customers/data/entities')
    const rows = await findWithDecryption(
      readEm(),
      CustomerEntity,
      { ...scoped, kind, deletedAt: null },
      { fields: ['id', 'displayName'] },
      scope,
    )
    const wanted = normalizeName(displayName)
    return rows.find((row) => normalizeName(row.displayName ?? '') === wanted)?.id ?? null
  }
  return {
    async ensureTag(tag) {
      const { CustomerTag } = await import('@open-mercato/core/modules/customers/data/entities')
      const existing = await findOneWithDecryption(readEm(), CustomerTag, { ...scoped, slug: tag.slug }, undefined, scope)
      if (existing) return existing.id
      const { result } = await commandBus.execute<Record<string, unknown>, { tagId: string }>('customers.tags.create', {
        input: { ...scoped, slug: tag.slug, label: tag.label, color: tag.color },
        ctx,
      })
      return result.tagId
    },
    findCompanyId: (displayName) => findEntityId('company', displayName),
    async createCompany(client, tagIds) {
      const { result } = await commandBus.execute<Record<string, unknown>, { entityId: string }>('customers.companies.create', {
        input: {
          ...scoped,
          displayName: client.displayName,
          legalName: client.legalName,
          industry: client.industry,
          sizeBucket: client.sizeBucket,
          domain: client.domain,
          websiteUrl: client.websiteUrl,
          primaryEmail: client.primaryEmail,
          primaryPhone: client.primaryPhone,
          description: client.description,
          lifecycleStage: 'customer',
          status: 'active',
          source: 'referral',
          tags: tagIds,
        },
        ctx,
      })
      await commandBus.execute('customers.addresses.create', {
        input: {
          ...scoped,
          entityId: result.entityId,
          name: 'Head office',
          purpose: 'office',
          companyName: client.legalName,
          addressLine1: client.address.addressLine1,
          city: client.address.city,
          region: client.address.region,
          postalCode: client.address.postalCode,
          country: client.address.country,
          isPrimary: true,
        },
        ctx,
      })
      return result.entityId
    },
    findPersonId: (displayName) => findEntityId('person', displayName),
    async createPerson(contact, companyId) {
      const { result } = await commandBus.execute<Record<string, unknown>, { entityId: string }>('customers.people.create', {
        input: {
          ...scoped,
          firstName: contact.firstName,
          lastName: contact.lastName,
          displayName: contactFullName(contact),
          jobTitle: contact.jobTitle,
          primaryEmail: contact.email,
          primaryPhone: contact.phone,
          companyEntityId: companyId,
          lifecycleStage: 'customer',
        },
        ctx,
      })
      return result.entityId
    },
    async findMeetingId(companyId, title) {
      const { CustomerInteraction } = await import('@open-mercato/core/modules/customers/data/entities')
      const meetings = await findWithDecryption(
        readEm(),
        CustomerInteraction,
        { entity: companyId, ...scoped, deletedAt: null },
        { fields: ['id', 'title'] },
        scope,
      )
      return meetings.find((meeting) => meeting.title === title)?.id ?? null
    },
    async createMeeting({ companyId, meeting, start, ownerUserId, participants, past }) {
      const { result } = await commandBus.execute<Record<string, unknown>, { interactionId: string }>(
        'customers.interactions.create',
        {
          input: {
            ...scoped,
            entityId: companyId,
            interactionType: meeting.interactionType,
            title: meeting.title,
            body: meeting.body,
            status: past ? 'done' : 'planned',
            scheduledAt: start.toISOString(),
            occurredAt: past ? start.toISOString() : null,
            durationMinutes: meeting.durationMinutes,
            allDay: false,
            location: meeting.location,
            ownerUserId,
            authorUserId: ownerUserId,
            participants: participants.length > 0 ? participants : null,
          },
          ctx,
        },
      )
      return result.interactionId
    },
  }
}

export function createPeopleSeedPort(container: AwilixContainer, scope: LegalReviewSeedScope): PeopleSeedPort {
  const commandBus = container.resolve<CommandBus>('commandBus')
  const ctx = buildSeedCommandContext(container, scope)
  const readEm = () => container.resolve<EntityManager>('em').fork()
  return {
    async ensureLawyer(lawyer) {
      const { User } = await import('@open-mercato/core/modules/auth/data/entities')
      const users = await findWithDecryption(
        readEm(),
        User,
        { tenantId: scope.tenantId, deletedAt: null },
        { fields: ['id', 'email'] },
        scope,
      )
      const existing = users.find((user) => normalizeName(user.email ?? '') === normalizeName(lawyer.email))
      if (existing) return existing.id
      const { result } = await commandBus.execute<Record<string, unknown>, { user: { id: string } }>('auth.users.create', {
        input: {
          email: lawyer.email,
          name: lawyer.name,
          password: `Demo-${randomBytes(18).toString('base64url')}`,
          organizationId: scope.organizationId,
          roles: ['employee'],
        },
        ctx,
      })
      const userId = String(result.user.id)
      try {
        await commandBus.execute('staff.team-members.create', {
          input: {
            tenantId: scope.tenantId,
            organizationId: scope.organizationId,
            displayName: lawyer.name,
            description: lawyer.jobTitle,
            userId,
            tags: ['legal'],
          },
          ctx,
        })
      } catch (error) {
        logger.warn('could not create the staff profile for a demo lawyer', { err: error })
      }
      return userId
    },
    async ensureOfficeHours(lawyers, officeHours, timezone) {
      const { User } = await import('@open-mercato/core/modules/auth/data/entities')
      const { StaffTeamMember } = await import('@open-mercato/core/modules/staff/data/entities')
      const { PlannerAvailabilityRuleSet } = await import('@open-mercato/core/modules/planner/data/entities')
      const scoped = { tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null }
      const existingRuleSet = await findOneWithDecryption(
        readEm(),
        PlannerAvailabilityRuleSet,
        { ...scoped, name: officeHours.name },
        undefined,
        scope,
      )
      let ruleSetId = existingRuleSet?.id ?? null
      if (!ruleSetId) {
        const { result } = await commandBus.execute<Record<string, unknown>, { ruleSetId: string }>(
          'planner.availability-rule-sets.create',
          {
            input: { ...scope, name: officeHours.name, description: officeHours.description, timezone },
            ctx,
          },
        )
        ruleSetId = String(result.ruleSetId)
        await commandBus.execute('planner.availability.weekly.replace', {
          input: {
            ...scope,
            subjectType: 'ruleset',
            subjectId: ruleSetId,
            timezone,
            windows: officeHours.weekdays.map((weekday) => ({ weekday, start: officeHours.start, end: officeHours.end })),
          },
          ctx,
        })
      }
      const users = await findWithDecryption(
        readEm(),
        User,
        { tenantId: scope.tenantId, deletedAt: null },
        { fields: ['id', 'email'] },
        scope,
      )
      const wanted = new Set(lawyers.map((lawyer) => normalizeName(lawyer.email)))
      const userIds = users.filter((user) => wanted.has(normalizeName(user.email ?? ''))).map((user) => user.id)
      if (!userIds.length) return ruleSetId
      const members = await findWithDecryption(readEm(), StaffTeamMember, { ...scoped, userId: { $in: userIds } }, undefined, scope)
      for (const member of members) {
        if (member.availabilityRuleSetId === ruleSetId) continue
        await commandBus.execute('staff.team-members.update', {
          input: { id: member.id, availabilityRuleSetId: ruleSetId },
          ctx,
        })
      }
      return ruleSetId
    },
  }
}

export function createDocumentSeedPort(em: EntityManager, scope: LegalReviewSeedScope): DocumentSeedPort {
  return {
    async findDocumentIdByTitle(title) {
      const { Document } = await import('@open-mercato/documents/modules/documents/data/entities')
      const documents = await findWithDecryption(
        em,
        Document,
        { tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null },
        { fields: ['id', 'title'] },
        scope,
      )
      return documents.find((document) => document.title === title)?.id ?? null
    },
    createDocument(ownerUserId, demo) {
      return createDemoDocument(em, scope, ownerUserId, demo)
    },
  }
}

export function createLegalCaseDemoPorts(container: AwilixContainer, em: EntityManager, scope: LegalReviewSeedScope): LegalCaseDemoPorts {
  return {
    crm: createCrmSeedPort(container, scope),
    people: createPeopleSeedPort(container, scope),
    documents: createDocumentSeedPort(em, scope),
  }
}

/**
 * Seeds the law-firm demo on top of the NDA review demo: the firm's three
 * lawyers, five client companies with addresses, tags and contacts, eleven
 * meetings over the last and next two weeks (the past "Legal meeting" with the
 * NDA action item is the demo's starting point) and four legal cases with full
 * contract documents. No review is started: the presenter runs it live.
 * Idempotent per organization (keyed by the demo case reference); every other
 * record is matched by name, title or email before it is created.
 */
async function ensureLawyerOfficeHours(ports: LegalCaseDemoPorts): Promise<void> {
  try {
    await ports.people.ensureOfficeHours(DEMO_LAWYERS, DEMO_OFFICE_HOURS, demoSeedTimezone())
  } catch (error) {
    logger.warn('could not set the demo lawyers office hours', { err: error })
  }
}

export async function seedLegalCaseDemoData(
  em: EntityManager,
  scope: LegalReviewSeedScope,
  ports: LegalCaseDemoPorts,
  now: Date = new Date(),
): Promise<LegalCaseDemoSeedResult> {
  const result: LegalCaseDemoSeedResult = {
    seeded: false,
    caseIds: {},
    companyIds: {},
    meetingIds: {},
    lawyerIds: {},
    documentIds: [],
  }
  const existing = await findOneWithDecryption(
    em,
    LegalCase,
    { ...scope, reference: DEMO_CASE_REFERENCE, deletedAt: null },
    undefined,
    scope,
  )
  if (existing) {
    await ensureLawyerOfficeHours(ports)
    return { ...result, caseIds: { [DEMO_CASE_REFERENCE]: existing.id } }
  }

  const ownerUserId = await resolveDemoOwnerUserId(em, scope)
  const lawyerContacts = new Map<string, MeetingParticipant>()
  for (const lawyer of DEMO_LAWYERS) {
    const userId = await ports.people.ensureLawyer(lawyer)
    if (!userId) continue
    result.lawyerIds[lawyer.key] = userId
    lawyerContacts.set(lawyer.key, { userId, name: lawyer.name, email: lawyer.email, status: 'accepted' })
  }
  await ensureLawyerOfficeHours(ports)

  const tagIds = new Map<string, string>()
  for (const tag of DEMO_CLIENT_TAGS) tagIds.set(tag.slug, await ports.crm.ensureTag(tag))

  const contactsByName = new Map<string, MeetingParticipant>()
  for (const client of DEMO_CLIENTS) {
    const clientTagIds = client.tags.map((slug) => tagIds.get(slug)).filter((id): id is string => Boolean(id))
    const companyId = (await ports.crm.findCompanyId(client.displayName)) ?? (await ports.crm.createCompany(client, clientTagIds))
    result.companyIds[client.key] = companyId
    for (const contact of client.contacts) {
      const name = contactFullName(contact)
      const personId = (await ports.crm.findPersonId(name)) ?? (await ports.crm.createPerson(contact, companyId))
      contactsByName.set(name, { userId: personId, name, email: contact.email, status: 'customer' })
    }
  }

  for (const meeting of DEMO_MEETINGS) {
    const companyId = result.companyIds[meeting.clientKey]
    if (!companyId) continue
    const start = demoMeetingStart(now, meeting)
    const participants = [
      ...meeting.lawyers.map((key) => lawyerContacts.get(key)),
      ...meeting.contacts.map((name) => contactsByName.get(name)),
    ].filter((entry): entry is MeetingParticipant => Boolean(entry))
    const owner = lawyerContacts.get(meeting.lawyers[0] ?? 'partner')?.userId ?? ownerUserId
    result.meetingIds[meeting.key] =
      (await ports.crm.findMeetingId(companyId, meeting.title)) ??
      (await ports.crm.createMeeting({ companyId, meeting, start, ownerUserId: owner, participants, past: start.getTime() < now.getTime() }))
  }

  const requesterUserId = result.lawyerIds.partner ?? ownerUserId
  for (const demoCase of DEMO_CASES) {
    const client = DEMO_CLIENTS.find((entry) => entry.key === demoCase.clientKey)
    const clientCompanyId = result.companyIds[demoCase.clientKey]
    if (!client || !clientCompanyId) continue
    const alreadySeeded = await findOneWithDecryption(
      em,
      LegalCase,
      { ...scope, reference: demoCase.reference, deletedAt: null },
      undefined,
      scope,
    )
    if (alreadySeeded) {
      result.caseIds[demoCase.reference] = alreadySeeded.id
      continue
    }
    const responsibleUserId = result.lawyerIds[demoCase.responsible] ?? ownerUserId
    const dueAt = demoCaseDueAt(now, demoCase.dueInDays)
    const legalCase = em.create(LegalCase, {
      ...scope,
      reference: demoCase.reference,
      title: demoCase.title,
      description: demoCase.description,
      clientCompanyId,
      clientName: client.displayName,
      responsibleUserId,
      practiceArea: demoCase.practiceArea,
      status: demoCase.status,
      sourceInteractionId: demoCase.sourceMeetingKey ? result.meetingIds[demoCase.sourceMeetingKey] ?? null : null,
      dueAt,
      createdAt: now,
      updatedAt: now,
    })
    em.persist(legalCase)
    await em.flush()
    result.caseIds[demoCase.reference] = legalCase.id

    for (const entry of demoCase.documents) {
      const demoDocument = entry.kind === 'sample' ? DEMO_AGREEMENTS.find((agreement) => agreement.key === entry.sampleKey) : entry.document
      if (!demoDocument) continue
      let documentId = await ports.documents.findDocumentIdByTitle(demoDocument.title)
      if (!documentId && ownerUserId) documentId = await ports.documents.createDocument(ownerUserId, demoDocument)
      if (!documentId) continue
      const alreadyAttached = await em.count(LegalMatter, { ...scope, documentId, deletedAt: null })
      if (alreadyAttached > 0) continue
      await createCaseMatter(
        em,
        legalCase,
        {
          documentId,
          purpose: demoCase.purpose,
          jurisdiction: demoCase.jurisdiction,
          agreementType: entry.agreementType,
          paper: entry.paper,
          requestedByUserId: requesterUserId,
          assigneeUserId: responsibleUserId,
          dueAt,
        },
        requesterUserId,
      )
      result.documentIds.push(documentId)
    }
  }

  result.seeded = true
  return result
}
