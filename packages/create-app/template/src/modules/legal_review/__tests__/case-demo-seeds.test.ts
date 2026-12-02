/** @jest-environment node */
import type { EntityManager } from '@mikro-orm/postgresql'

const findOneWithDecryption = jest.fn()
jest.mock('@open-mercato/shared/lib/encryption/find', () => ({
  findOneWithDecryption: (...args: unknown[]) => findOneWithDecryption(...args),
  findWithDecryption: jest.fn(),
}))
jest.mock('@open-mercato/core/modules/auth/data/entities', () => ({ User: class User {} }))
jest.mock('@open-mercato/documents/modules/documents/data/entities', () => ({
  Document: class Document {},
  DocumentContent: class DocumentContent {},
}))
jest.mock('../data/entities', () => ({ LegalCase: class LegalCase {}, LegalMatter: class LegalMatter {} }))

import { seedLegalCaseDemoData, type LegalCaseDemoPorts } from '../lib/caseDemoSeeds'
import {
  DEMO_CASES,
  DEMO_CASE_COUNTER_DRAFT,
  DEMO_CASE_REFERENCE,
  DEMO_OFFICE_HOURS,
  DEMO_CLIENTS,
  DEMO_LAWYERS,
  DEMO_MEETINGS,
  DEMO_SOURCE_MEETING_KEY,
  demoMeetingStart,
} from '../lib/caseDemoContent'
import { DEMO_AGREEMENTS } from '../lib/demoContent'
import { LEGAL_MEETING_EVENT_TYPE_KEY } from '../lib/constants'

const SCOPE = { tenantId: '0b4c1d2e-3f40-4a51-8b62-7c8d9e0f1a2b', organizationId: '5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d' }
const OWNER_ID = '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f'
const NOW = new Date('2026-12-01T09:00:00')

function buildEm(attachedCount = 0) {
  const created: Array<{ entity: string; row: Record<string, unknown> }> = []
  const em = {
    create: jest.fn((entity: { name: string }, data: Record<string, unknown>) => {
      const row = { id: `${entity.name}-${created.length + 1}`, ...data }
      created.push({ entity: entity.name, row })
      return row
    }),
    persist: jest.fn(),
    flush: jest.fn().mockResolvedValue(undefined),
    count: jest.fn(async () => attachedCount),
  }
  return { em: em as unknown as EntityManager, created }
}

function buildPorts(options: { existingCompanies?: Record<string, string> } = {}) {
  const ports = {
    crm: {
      ensureTag: jest.fn(async (tag: { slug: string }) => `tag-${tag.slug}`),
      findCompanyId: jest.fn(async (name: string) => options.existingCompanies?.[name] ?? null),
      createCompany: jest.fn(async (client: { key: string }) => `company-${client.key}`),
      findPersonId: jest.fn(async () => null),
      createPerson: jest.fn(async (contact: { lastName: string }) => `person-${contact.lastName}`),
      findMeetingId: jest.fn(async () => null),
      createMeeting: jest.fn(async ({ meeting }: { meeting: { key: string } }) => `meeting-${meeting.key}`),
    },
    people: {
      ensureLawyer: jest.fn(async (lawyer: { key: string }) => `user-${lawyer.key}`),
      ensureOfficeHours: jest.fn(async () => 'office-hours'),
    },
    documents: {
      findDocumentIdByTitle: jest.fn(async (title: string) => {
        const sample = DEMO_AGREEMENTS.find((agreement) => agreement.title === title)
        return sample ? `sample-${sample.key}` : null
      }),
      createDocument: jest.fn(async (_owner: string, demo: { key: string }) => `document-${demo.key}`),
    },
  }
  return ports as typeof ports & LegalCaseDemoPorts
}

function mockLookups(options: { demoCaseExists: boolean }) {
  findOneWithDecryption.mockImplementation(async (_em: unknown, entity: { name: string }, where: { reference?: string }) => {
    if (entity.name === 'LegalCase') return options.demoCaseExists && where.reference === DEMO_CASE_REFERENCE ? { id: 'existing-case' } : null
    if (entity.name === 'User') return { id: OWNER_ID }
    return null
  })
}

describe('legal cases demo content', () => {
  it('uses fictional .example domains for clients, contacts and the firm', () => {
    for (const client of DEMO_CLIENTS) {
      expect(client.domain.endsWith('.example')).toBe(true)
      expect(client.contacts.length).toBeGreaterThanOrEqual(1)
      expect(client.contacts.length).toBeLessThanOrEqual(3)
      for (const contact of client.contacts) expect(contact.email.endsWith('.example')).toBe(true)
    }
    for (const lawyer of DEMO_LAWYERS) expect(lawyer.email.endsWith('.example')).toBe(true)
    expect(DEMO_CLIENTS.length).toBeGreaterThanOrEqual(4)
  })

  it('has a past legal meeting with an NDA action item and meetings spread over four weeks', () => {
    const source = DEMO_MEETINGS.find((meeting) => meeting.key === DEMO_SOURCE_MEETING_KEY)
    expect(source).toMatchObject({ interactionType: LEGAL_MEETING_EVENT_TYPE_KEY })
    expect(source?.dayOffset).toBeLessThan(0)
    expect(source?.body).toMatch(/Prepare the contract/)
    expect(source?.body).toContain(DEMO_CASE_REFERENCE)
    const offsets = DEMO_MEETINGS.map((meeting) => meeting.dayOffset)
    expect(Math.min(...offsets)).toBeGreaterThanOrEqual(-14)
    expect(Math.max(...offsets)).toBeLessThanOrEqual(14)
    expect(offsets.filter((offset) => offset > 0).length).toBeGreaterThanOrEqual(4)
  })

  it('attaches only documents with full contract text', () => {
    for (const demoCase of DEMO_CASES) {
      expect(demoCase.reference).toMatch(/^LC-2026-\d{4}$/)
      for (const entry of demoCase.documents) {
        const html = entry.kind === 'sample' ? DEMO_AGREEMENTS.find((agreement) => agreement.key === entry.sampleKey)?.html : entry.document.html
        expect((html ?? '').length).toBeGreaterThan(1000)
      }
    }
    expect(DEMO_CASE_COUNTER_DRAFT.html).toContain('Harbor Lane Analytics Inc.')
    expect(DEMO_CASE_COUNTER_DRAFT.html).not.toContain('Brightwater')
  })

  it('places meetings relative to the seed date on weekdays only', () => {
    const past = demoMeetingStart(NOW, { dayOffset: -2, hour: 10, minute: 0 })
    expect(past.getDay()).toBe(5)
    expect(past.getDate()).toBe(27)
    expect(past.getHours()).toBe(10)
    const upcoming = demoMeetingStart(NOW, { dayOffset: 5, hour: 9, minute: 30 })
    expect(upcoming.getDay()).toBe(1)
    expect(upcoming.getDate()).toBe(7)
    const weekday = demoMeetingStart(NOW, { dayOffset: 1, hour: 9, minute: 0 })
    expect(weekday.getDate()).toBe(2)
  })
})

describe('seedLegalCaseDemoData', () => {
  beforeEach(() => findOneWithDecryption.mockReset())

  it('creates lawyers, clients with contacts, meetings with participants and cases with unreviewed documents', async () => {
    mockLookups({ demoCaseExists: false })
    const { em, created } = buildEm()
    const ports = buildPorts()
    const result = await seedLegalCaseDemoData(em, SCOPE, ports, NOW)

    expect(result.seeded).toBe(true)
    expect(ports.people.ensureLawyer).toHaveBeenCalledTimes(DEMO_LAWYERS.length)
    expect(ports.people.ensureOfficeHours).toHaveBeenCalledWith(DEMO_LAWYERS, DEMO_OFFICE_HOURS, expect.any(String))
    expect(ports.crm.createCompany).toHaveBeenCalledTimes(DEMO_CLIENTS.length)
    expect(ports.crm.createPerson).toHaveBeenCalledTimes(DEMO_CLIENTS.reduce((sum, client) => sum + client.contacts.length, 0))
    expect(ports.crm.createMeeting).toHaveBeenCalledTimes(DEMO_MEETINGS.length)
    const source = ports.crm.createMeeting.mock.calls.map(([input]) => input as { meeting: { key: string }; past: boolean; participants: Array<{ status: string }> })
      .find((input) => input.meeting.key === DEMO_SOURCE_MEETING_KEY)
    expect(source?.past).toBe(true)
    expect(source?.participants.map((participant) => participant.status)).toEqual(['accepted', 'accepted', 'customer', 'customer'])

    const cases = created.filter((entry) => entry.entity === 'LegalCase').map((entry) => entry.row)
    expect(cases.map((row) => row.reference)).toEqual(DEMO_CASES.map((demoCase) => demoCase.reference))
    const demoCase = cases.find((row) => row.reference === DEMO_CASE_REFERENCE)
    expect(demoCase).toMatchObject({
      clientName: 'Harbor Lane Analytics',
      responsibleUserId: 'user-associate',
      sourceInteractionId: `meeting-${DEMO_SOURCE_MEETING_KEY}`,
    })
    expect(demoCase?.dueAt).toBeInstanceOf(Date)

    const matters = created.filter((entry) => entry.entity === 'LegalMatter').map((entry) => entry.row)
    const demoMatters = matters.filter((matter) => matter.caseId === demoCase?.id)
    expect(demoMatters.map((matter) => matter.documentId)).toEqual(['sample-nda-red-lines', `document-${DEMO_CASE_COUNTER_DRAFT.key}`])
    for (const matter of demoMatters) expect(String(matter.reference)).toMatch(new RegExp(`^${DEMO_CASE_REFERENCE}-D\\d$`))
    for (const matter of matters) {
      expect(matter).toMatchObject({ stage: 'requested', requestedByUserId: 'user-partner' })
    }
    expect(ports.documents.createDocument).toHaveBeenCalledTimes(1)
  })

  it('reuses CRM companies that already exist', async () => {
    mockLookups({ demoCaseExists: false })
    const { em } = buildEm()
    const ports = buildPorts({ existingCompanies: { 'Harbor Lane Analytics': 'crm-harbor' } })
    const result = await seedLegalCaseDemoData(em, SCOPE, ports, NOW)
    expect(result.companyIds['harbor-lane']).toBe('crm-harbor')
    expect(ports.crm.createCompany).toHaveBeenCalledTimes(DEMO_CLIENTS.length - 1)
  })

  it('does nothing when the demo case already exists in the organization', async () => {
    mockLookups({ demoCaseExists: true })
    const { em, created } = buildEm()
    const ports = buildPorts()
    const result = await seedLegalCaseDemoData(em, SCOPE, ports, NOW)
    expect(result).toMatchObject({ seeded: false, caseIds: { [DEMO_CASE_REFERENCE]: 'existing-case' } })
    expect(created).toHaveLength(0)
    expect(ports.people.ensureLawyer).not.toHaveBeenCalled()
    expect(ports.crm.createCompany).not.toHaveBeenCalled()
  })

  it('still gives the lawyers office hours when the demo case already exists', async () => {
    mockLookups({ demoCaseExists: true })
    const { em } = buildEm()
    const ports = buildPorts()
    await seedLegalCaseDemoData(em, SCOPE, ports, NOW)
    expect(ports.people.ensureOfficeHours).toHaveBeenCalledWith(DEMO_LAWYERS, DEMO_OFFICE_HOURS, expect.any(String))
  })

  it('keeps seeding when the office hours cannot be set', async () => {
    mockLookups({ demoCaseExists: false })
    const { em } = buildEm()
    const ports = buildPorts()
    ports.people.ensureOfficeHours.mockRejectedValueOnce(new Error('planner unavailable'))
    const result = await seedLegalCaseDemoData(em, SCOPE, ports, NOW)
    expect(result.seeded).toBe(true)
  })

  it('office hours cover every seeded meeting on a weekday', () => {
    const toMinutes = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3))
    for (const meeting of DEMO_MEETINGS) {
      const start = meeting.hour * 60 + meeting.minute
      expect(start).toBeGreaterThanOrEqual(toMinutes(DEMO_OFFICE_HOURS.start))
      expect(start + meeting.durationMinutes).toBeLessThanOrEqual(toMinutes(DEMO_OFFICE_HOURS.end))
    }
  })

  it('does not attach a document that already has a matter', async () => {
    mockLookups({ demoCaseExists: false })
    const { em, created } = buildEm(1)
    await seedLegalCaseDemoData(em, SCOPE, buildPorts(), NOW)
    expect(created.filter((entry) => entry.entity === 'LegalMatter')).toHaveLength(0)
  })
})
