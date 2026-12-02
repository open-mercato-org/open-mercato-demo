import { DEMO_AGREEMENTS, type DemoDocument } from './demoContent'
import { LEGAL_MEETING_EVENT_TYPE_KEY } from './constants'

/**
 * Law-firm demo content. Every person, company, domain and address below is
 * fictional; domains use the reserved `.example` TLD.
 */

export const DEMO_FIRM_DOMAIN = 'whitfield-marsh.example'

/** The firm's own people: auth users plus staff team members with job titles. */
export type DemoLawyer = {
  key: 'partner' | 'associate' | 'paralegal'
  name: string
  email: string
  jobTitle: string
}

export const DEMO_LAWYERS: DemoLawyer[] = [
  {
    key: 'partner',
    name: 'Eleanor Whitfield',
    email: `eleanor.whitfield@${DEMO_FIRM_DOMAIN}`,
    jobTitle: 'Partner, Commercial & Technology',
  },
  {
    key: 'associate',
    name: 'Marcus Bennett',
    email: `marcus.bennett@${DEMO_FIRM_DOMAIN}`,
    jobTitle: 'Senior Associate, Commercial Contracts',
  },
  {
    key: 'paralegal',
    name: 'Priya Raman',
    email: `priya.raman@${DEMO_FIRM_DOMAIN}`,
    jobTitle: 'Paralegal, Legal Operations',
  },
]

export type DemoOfficeHours = {
  name: string
  description: string
  weekdays: number[]
  start: string
  end: string
}

/** Weekly availability for the firm's lawyers, in the seed timezone (the same one the demo meetings use). */
export const DEMO_OFFICE_HOURS: DemoOfficeHours = {
  name: 'Whitfield Marsh office hours',
  description: 'Office hours for fee earners and legal operations: Monday to Friday, 08:30 to 18:30.',
  weekdays: [1, 2, 3, 4, 5],
  start: '08:30',
  end: '18:30',
}

export function demoSeedTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
}

export type DemoContact = {
  firstName: string
  lastName: string
  jobTitle: string
  email: string
  phone: string
}

export type DemoAddress = {
  addressLine1: string
  city: string
  region?: string
  postalCode: string
  country: string
}

/** Clients of the firm (CRM companies). */
export type DemoClient = {
  key: string
  displayName: string
  legalName: string
  industry: string
  sizeBucket: string
  domain: string
  websiteUrl: string
  primaryEmail: string
  primaryPhone: string
  description: string
  address: DemoAddress
  tags: string[]
  contacts: DemoContact[]
}

export const DEMO_CLIENT_TAGS: Array<{ slug: string; label: string; color: string }> = [
  { slug: 'legal-client', label: 'Legal client', color: 'blue' },
  { slug: 'retainer', label: 'Retainer', color: 'green' },
  { slug: 'priority', label: 'Priority', color: 'orange' },
  { slug: 'new-client', label: 'New client', color: 'purple' },
]

export const DEMO_CLIENTS: DemoClient[] = [
  {
    key: 'harbor-lane',
    displayName: 'Harbor Lane Analytics',
    legalName: 'Harbor Lane Analytics Inc.',
    industry: 'Software & analytics',
    sizeBucket: '51-200',
    domain: 'harborlane-analytics.example',
    websiteUrl: 'https://www.harborlane-analytics.example',
    primaryEmail: 'legal@harborlane-analytics.example',
    primaryPhone: '+1 617 555 0142',
    description:
      'Customer analytics platform for retail and logistics operators. Preparing a joint analytics offering with the firm’s client and needs its confidentiality and data-sharing paperwork in place before the pilot.',
    address: { addressLine1: '200 Seaport Boulevard, Suite 410', city: 'Boston', region: 'MA', postalCode: '02210', country: 'US' },
    tags: ['legal-client', 'priority', 'new-client'],
    contacts: [
      { firstName: 'Daniel', lastName: 'Okafor', jobTitle: 'General Counsel', email: 'daniel.okafor@harborlane-analytics.example', phone: '+1 617 555 0187' },
      { firstName: 'Sofia', lastName: 'Lindqvist', jobTitle: 'VP Partnerships', email: 'sofia.lindqvist@harborlane-analytics.example', phone: '+1 617 555 0193' },
    ],
  },
  {
    key: 'brightwater',
    displayName: 'Brightwater Logistics',
    legalName: 'Brightwater Logistics Ltd',
    industry: 'Logistics & warehousing',
    sizeBucket: '201-500',
    domain: 'brightwater-logistics.example',
    websiteUrl: 'https://www.brightwater-logistics.example',
    primaryEmail: 'contracts@brightwater-logistics.example',
    primaryPhone: '+44 161 555 0420',
    description:
      'UK warehouse and fulfilment operator with eleven sites in the North West. Long-standing retainer client: supplier agreements, warehouse capacity partnerships and employment matters.',
    address: { addressLine1: '14 Trafford Wharf Road', city: 'Manchester', postalCode: 'M17 1EX', country: 'GB' },
    tags: ['legal-client', 'retainer'],
    contacts: [
      { firstName: 'Hannah', lastName: 'Clarke', jobTitle: 'Head of Procurement', email: 'hannah.clarke@brightwater-logistics.example', phone: '+44 161 555 0431' },
      { firstName: 'Oliver', lastName: 'Pryce', jobTitle: 'Chief Operating Officer', email: 'oliver.pryce@brightwater-logistics.example', phone: '+44 161 555 0402' },
      { firstName: 'Amira', lastName: 'Haddad', jobTitle: 'HR Director', email: 'amira.haddad@brightwater-logistics.example', phone: '+44 161 555 0455' },
    ],
  },
  {
    key: 'quillfeather',
    displayName: 'Quillfeather Software',
    legalName: 'Quillfeather Software GmbH',
    industry: 'Software',
    sizeBucket: '11-50',
    domain: 'quillfeather.example',
    websiteUrl: 'https://www.quillfeather.example',
    primaryEmail: 'office@quillfeather.example',
    primaryPhone: '+49 30 5550 1180',
    description:
      'Berlin software house building a document automation platform. The firm advises on software licensing, open-source compliance and employment contracts for new engineering hires.',
    address: { addressLine1: 'Torstraße 118', city: 'Berlin', postalCode: '10119', country: 'DE' },
    tags: ['legal-client'],
    contacts: [
      { firstName: 'Lena', lastName: 'Hartmann', jobTitle: 'Chief Executive Officer', email: 'lena.hartmann@quillfeather.example', phone: '+49 30 5550 1181' },
      { firstName: 'Jonas', lastName: 'Weber', jobTitle: 'Head of Engineering', email: 'jonas.weber@quillfeather.example', phone: '+49 30 5550 1186' },
    ],
  },
  {
    key: 'northgale',
    displayName: 'Northgale Freight Cooperative',
    legalName: 'Northgale Freight Cooperative U.A.',
    industry: 'Transportation',
    sizeBucket: '501-1000',
    domain: 'northgale-freight.example',
    websiteUrl: 'https://www.northgale-freight.example',
    primaryEmail: 'legal@northgale-freight.example',
    primaryPhone: '+31 10 555 0730',
    description:
      'Road-freight cooperative of 140 member carriers operating across the Benelux and Germany. Negotiating a new carrier framework agreement with revised liability caps.',
    address: { addressLine1: 'Waalhaven Zuidzijde 21', city: 'Rotterdam', postalCode: '3089 JH', country: 'NL' },
    tags: ['legal-client', 'retainer'],
    contacts: [
      { firstName: 'Pieter', lastName: 'van Dijk', jobTitle: 'Legal Counsel', email: 'pieter.vandijk@northgale-freight.example', phone: '+31 10 555 0741' },
    ],
  },
  {
    key: 'pinecrest',
    displayName: 'Pinecrest Health Partners',
    legalName: 'Pinecrest Health Partners LLC',
    industry: 'Healthcare services',
    sizeBucket: '51-200',
    domain: 'pinecrest-health.example',
    websiteUrl: 'https://www.pinecrest-health.example',
    primaryEmail: 'compliance@pinecrest-health.example',
    primaryPhone: '+1 503 555 0164',
    description:
      'Regional network of outpatient clinics in Oregon. Exploring a short-form NDA ahead of a vendor evaluation for patient scheduling software.',
    address: { addressLine1: '1120 NW Couch Street, Floor 6', city: 'Portland', region: 'OR', postalCode: '97209', country: 'US' },
    tags: ['legal-client', 'new-client'],
    contacts: [
      { firstName: 'Rachel', lastName: 'Moreno', jobTitle: 'Compliance Officer', email: 'rachel.moreno@pinecrest-health.example', phone: '+1 503 555 0171' },
      { firstName: 'Thomas', lastName: 'Achebe', jobTitle: 'Director of Operations', email: 'thomas.achebe@pinecrest-health.example', phone: '+1 503 555 0178' },
    ],
  },
]

/** A CRM calendar entry relative to the seed date. */
export type DemoMeeting = {
  key: string
  clientKey: string
  interactionType: 'meeting' | 'call' | typeof LEGAL_MEETING_EVENT_TYPE_KEY
  title: string
  body: string
  dayOffset: number
  hour: number
  minute: number
  durationMinutes: number
  location: string | null
  lawyers: DemoLawyer['key'][]
  contacts: string[]
}

export const DEMO_SOURCE_MEETING_KEY = 'harbor-lane-kickoff'

const video = (slug: string) => `Video call · https://meet.${DEMO_FIRM_DOMAIN}/${slug}`

export const DEMO_MEETINGS: DemoMeeting[] = [
  {
    key: 'northgale-framework-intro',
    clientKey: 'northgale',
    interactionType: 'call',
    title: 'Carrier framework agreement — first read-through',
    body: [
      'Attendees: Pieter van Dijk (Northgale), Marcus Bennett.',
      'Walked through the current carrier framework agreement. Northgale wants liability capped at 8.33 SDR/kg in line with CMR and a clearer claims notification window.',
      'Next step: Marcus to send a mark-up of clauses 9 (liability) and 12 (claims) by the end of next week.',
    ].join('\n'),
    dayOffset: -12,
    hour: 15,
    minute: 0,
    durationMinutes: 45,
    location: video('northgale-framework'),
    lawyers: ['associate'],
    contacts: ['Pieter van Dijk'],
  },
  {
    key: 'quillfeather-licensing',
    clientKey: 'quillfeather',
    interactionType: 'meeting',
    title: 'Open-source licence review with Quillfeather',
    body: [
      'Attendees: Lena Hartmann, Jonas Weber (Quillfeather), Eleanor Whitfield, Marcus Bennett.',
      'Reviewed the dependency audit: two AGPL components in the rendering service must be replaced before the enterprise release.',
      'Agreed to prepare a one-way NDA so Quillfeather can share the platform roadmap with the escrow agent.',
    ].join('\n'),
    dayOffset: -8,
    hour: 14,
    minute: 0,
    durationMinutes: 60,
    location: 'Quillfeather office, Torstraße 118, Berlin',
    lawyers: ['partner', 'associate'],
    contacts: ['Lena Hartmann', 'Jonas Weber'],
  },
  {
    key: 'brightwater-supplier-review',
    clientKey: 'brightwater',
    interactionType: 'meeting',
    title: 'Supplier agreement renewal — Brightwater Logistics',
    body: [
      'Attendees: Hannah Clarke (Brightwater), Marcus Bennett, Priya Raman.',
      'Went through the open points in the racking supplier agreement: service levels, termination for convenience and the warehouse capacity partnership NDA.',
      'Brightwater will send the signed capacity partnership NDA back once the review is complete.',
    ].join('\n'),
    dayOffset: -5,
    hour: 11,
    minute: 0,
    durationMinutes: 60,
    location: 'Whitfield Marsh LLP, Meeting room 3',
    lawyers: ['associate', 'paralegal'],
    contacts: ['Hannah Clarke'],
  },
  {
    key: DEMO_SOURCE_MEETING_KEY,
    clientKey: 'harbor-lane',
    interactionType: LEGAL_MEETING_EVENT_TYPE_KEY,
    title: 'NDA kick-off with Harbor Lane Analytics',
    body: [
      'Minutes — NDA kick-off with Harbor Lane Analytics',
      'Attendees: Daniel Okafor (General Counsel), Sofia Lindqvist (VP Partnerships), Eleanor Whitfield, Marcus Bennett.',
      '1. Context: Harbor Lane and our client want to evaluate a joint customer analytics offering. Pilot data exchange is planned to start next month.',
      '2. Paper: Harbor Lane circulated its mutual NDA draft (LG-2001, counterparty paper). Our client prefers to sign on our own paper.',
      '3. Concerns raised: perpetual confidentiality, a residuals clause, an 18-month non-solicitation and liquidated damages of USD 500,000 per breach.',
      'Action items:',
      '- Prepare the contract: review Harbor Lane’s NDA against our NDA playbook and prepare our counter-draft (owner: Marcus Bennett, due in 3 days).',
      '- Eleanor Whitfield to confirm with the client that Delaware law is acceptable as a fallback.',
      'Legal case LC-2026-0142 opened for this work.',
    ].join('\n'),
    dayOffset: -2,
    hour: 10,
    minute: 0,
    durationMinutes: 60,
    location: 'Harbor Lane Analytics, 200 Seaport Boulevard, Boston — 4th floor',
    lawyers: ['partner', 'associate'],
    contacts: ['Daniel Okafor', 'Sofia Lindqvist'],
  },
  {
    key: 'pinecrest-intro',
    clientKey: 'pinecrest',
    interactionType: 'call',
    title: 'Introductory call with Pinecrest Health Partners',
    body: [
      'Attendees: Rachel Moreno (Pinecrest), Eleanor Whitfield.',
      'Pinecrest is evaluating a patient scheduling vendor and received a short-form NDA. Asked us to check it before signature, with attention to HIPAA-related disclosures.',
    ].join('\n'),
    dayOffset: -1,
    hour: 16,
    minute: 30,
    durationMinutes: 30,
    location: video('pinecrest-intro'),
    lawyers: ['partner'],
    contacts: ['Rachel Moreno'],
  },
  {
    key: 'brightwater-hr',
    clientKey: 'brightwater',
    interactionType: 'meeting',
    title: 'Employment handbook update — Brightwater Logistics',
    body: [
      'Agenda:',
      '1. Hybrid working policy for site supervisors.',
      '2. Updates to the disciplinary procedure after the ACAS code changes.',
      '3. Timeline for rolling out the revised handbook across all sites.',
    ].join('\n'),
    dayOffset: 1,
    hour: 10,
    minute: 0,
    durationMinutes: 60,
    location: video('brightwater-hr'),
    lawyers: ['associate', 'paralegal'],
    contacts: ['Amira Haddad'],
  },
  {
    key: 'northgale-markup',
    clientKey: 'northgale',
    interactionType: 'meeting',
    title: 'Carrier framework mark-up discussion',
    body: [
      'Agenda:',
      '1. Liability cap and exclusions (clause 9).',
      '2. Claims notification window (clause 12).',
      '3. Insurance requirements for member carriers.',
    ].join('\n'),
    dayOffset: 3,
    hour: 14,
    minute: 0,
    durationMinutes: 90,
    location: 'Whitfield Marsh LLP, Meeting room 1',
    lawyers: ['associate'],
    contacts: ['Pieter van Dijk'],
  },
  {
    key: 'harbor-lane-markup',
    clientKey: 'harbor-lane',
    interactionType: LEGAL_MEETING_EVENT_TYPE_KEY,
    title: 'NDA mark-up walkthrough with Harbor Lane Analytics',
    body: [
      'Agenda:',
      '1. Present the review of Harbor Lane’s NDA draft (LG-2001) and our counter-draft.',
      '2. Agree positions on term, residuals, non-solicitation and remedies.',
      '3. Signature timeline before the pilot data exchange.',
    ].join('\n'),
    dayOffset: 5,
    hour: 9,
    minute: 30,
    durationMinutes: 60,
    location: video('harbor-lane-markup'),
    lawyers: ['partner', 'associate'],
    contacts: ['Daniel Okafor'],
  },
  {
    key: 'quillfeather-employment',
    clientKey: 'quillfeather',
    interactionType: 'meeting',
    title: 'Engineering hires — employment contract templates',
    body: [
      'Agenda:',
      '1. IP assignment and moonlighting clauses under German law.',
      '2. Probation period and notice periods.',
      '3. Template sign-off for the five January hires.',
    ].join('\n'),
    dayOffset: 8,
    hour: 13,
    minute: 0,
    durationMinutes: 60,
    location: video('quillfeather-employment'),
    lawyers: ['associate', 'paralegal'],
    contacts: ['Jonas Weber'],
  },
  {
    key: 'pinecrest-nda',
    clientKey: 'pinecrest',
    interactionType: LEGAL_MEETING_EVENT_TYPE_KEY,
    title: 'Short-form NDA review with Pinecrest Health Partners',
    body: [
      'Agenda:',
      '1. Findings on the vendor’s short-form NDA (LG-2004).',
      '2. Handling of protected health information during the evaluation.',
      '3. Recommended changes before signature.',
    ].join('\n'),
    dayOffset: 11,
    hour: 17,
    minute: 0,
    durationMinutes: 45,
    location: video('pinecrest-nda'),
    lawyers: ['partner'],
    contacts: ['Rachel Moreno', 'Thomas Achebe'],
  },
  {
    key: 'brightwater-quarterly',
    clientKey: 'brightwater',
    interactionType: 'meeting',
    title: 'Quarterly legal review — Brightwater Logistics',
    body: [
      'Agenda:',
      '1. Status of open matters: supplier renewal, capacity partnership NDA, handbook update.',
      '2. Upcoming contract renewals in Q1.',
      '3. Fee estimate for the next quarter.',
    ].join('\n'),
    dayOffset: 13,
    hour: 10,
    minute: 0,
    durationMinutes: 60,
    location: 'Brightwater Logistics, 14 Trafford Wharf Road, Manchester',
    lawyers: ['partner', 'associate'],
    contacts: ['Oliver Pryce', 'Hannah Clarke'],
  },
]

export type DemoCaseDocument =
  | { kind: 'sample'; sampleKey: string; paper: 'ours' | 'counterparty'; agreementType: 'mutual_nda' | 'one_way_nda' | 'other' }
  | { kind: 'new'; document: DemoDocument; paper: 'ours' | 'counterparty'; agreementType: 'mutual_nda' | 'one_way_nda' | 'other' }

export type DemoCase = {
  reference: string
  title: string
  description: string
  clientKey: string
  practiceArea: 'commercial' | 'corporate' | 'employment' | 'ip' | 'litigation' | 'other'
  status: 'intake' | 'in_progress' | 'in_review' | 'closed'
  responsible: DemoLawyer['key']
  dueInDays: number
  jurisdiction: string
  purpose: string
  sourceMeetingKey: string | null
  documents: DemoCaseDocument[]
}

function counterDraft(): DemoDocument {
  const clean = DEMO_AGREEMENTS.find((agreement) => agreement.key === 'nda-clean')
  const html = (clean?.html ?? '')
    .replace(/LG-2002/g, 'LC-2026-0142')
    .replace(/4 November 2026/g, '2 December 2026')
    .replace(/Brightwater Logistics Ltd, a company registered in England and Wales/g, 'Harbor Lane Analytics Inc., a Delaware corporation')
    .replace(/Brightwater Logistics Ltd/g, 'Harbor Lane Analytics Inc.')
    .replace(/Brightwater/g, 'Harbor Lane')
    .replace(/a warehouse capacity partnership/g, 'a joint customer analytics offering')
  return {
    key: 'harbor-lane-counter-draft',
    title: 'LC-2026-0142 · Mutual NDA · Harbor Lane Analytics (our counter-draft)',
    html,
  }
}

/** Our counter-draft for the demo case, on the firm's paper (full contract text). */
export const DEMO_CASE_COUNTER_DRAFT: DemoDocument = counterDraft()

export const DEMO_CASE_REFERENCE = 'LC-2026-0142'

export const DEMO_CASES: DemoCase[] = [
  {
    reference: DEMO_CASE_REFERENCE,
    title: 'Harbor Lane Analytics — joint analytics NDA',
    description: [
      'Harbor Lane Analytics and our client want to evaluate a joint customer analytics offering; pilot data exchange is planned for next month.',
      'Harbor Lane sent its mutual NDA draft on counterparty paper (LG-2001). We review it against the firm’s NDA playbook and answer with our counter-draft on our own paper.',
      'Key issues from the kick-off: perpetual confidentiality, residuals, non-solicitation and liquidated damages.',
    ].join(' '),
    clientKey: 'harbor-lane',
    practiceArea: 'commercial',
    status: 'in_progress',
    responsible: 'associate',
    dueInDays: 3,
    jurisdiction: 'US',
    purpose: 'Evaluation of a joint customer analytics offering',
    sourceMeetingKey: DEMO_SOURCE_MEETING_KEY,
    documents: [
      { kind: 'sample', sampleKey: 'nda-red-lines', paper: 'counterparty', agreementType: 'mutual_nda' },
      { kind: 'new', document: DEMO_CASE_COUNTER_DRAFT, paper: 'ours', agreementType: 'mutual_nda' },
    ],
  },
  {
    reference: 'LC-2026-0137',
    title: 'Brightwater Logistics — warehouse capacity partnership NDA',
    description: [
      'Brightwater is entering a warehouse capacity partnership and asked us to confirm its mutual NDA, drafted on our paper, before signature.',
      'The draft follows the firm’s standard positions; the review should confirm there are no blocking deviations.',
    ].join(' '),
    clientKey: 'brightwater',
    practiceArea: 'commercial',
    status: 'in_progress',
    responsible: 'associate',
    dueInDays: 6,
    jurisdiction: 'GB',
    purpose: 'Evaluation of a warehouse capacity partnership',
    sourceMeetingKey: 'brightwater-supplier-review',
    documents: [{ kind: 'sample', sampleKey: 'nda-clean', paper: 'ours', agreementType: 'mutual_nda' }],
  },
  {
    reference: 'LC-2026-0129',
    title: 'Quillfeather Software — one-way NDA for roadmap disclosure',
    description: [
      'Quillfeather will disclose its document automation roadmap to an escrow agent under a one-way NDA.',
      'We review the counterparty draft for term, permitted disclosures and governing law before Quillfeather signs.',
    ].join(' '),
    clientKey: 'quillfeather',
    practiceArea: 'ip',
    status: 'intake',
    responsible: 'partner',
    dueInDays: 10,
    jurisdiction: 'DE',
    purpose: 'Disclosure of the platform roadmap to an escrow agent',
    sourceMeetingKey: 'quillfeather-licensing',
    documents: [{ kind: 'sample', sampleKey: 'nda-mixed-warnings', paper: 'counterparty', agreementType: 'one_way_nda' }],
  },
  {
    reference: 'LC-2026-0118',
    title: 'Pinecrest Health Partners — vendor evaluation NDA',
    description: [
      'Pinecrest received a short-form NDA from a patient scheduling vendor.',
      'Check the draft for one-sided terms and for the handling of protected health information before the evaluation starts.',
    ].join(' '),
    clientKey: 'pinecrest',
    practiceArea: 'commercial',
    status: 'intake',
    responsible: 'partner',
    dueInDays: 12,
    jurisdiction: 'US',
    purpose: 'Evaluation of a patient scheduling vendor',
    sourceMeetingKey: 'pinecrest-intro',
    documents: [{ kind: 'sample', sampleKey: 'nda-edge-cases', paper: 'counterparty', agreementType: 'other' }],
  },
]

/**
 * Wall-clock start of a demo meeting, `dayOffset` days from `now`, moved off
 * weekends (the calendar hides weekends by default): past meetings move back to
 * Friday, upcoming ones forward to Monday.
 */
export function demoMeetingStart(now: Date, meeting: Pick<DemoMeeting, 'dayOffset' | 'hour' | 'minute'>): Date {
  const start = new Date(now.getTime())
  start.setDate(start.getDate() + meeting.dayOffset)
  const day = start.getDay()
  if (day === 6) start.setDate(start.getDate() + (meeting.dayOffset < 0 ? -1 : 2))
  if (day === 0) start.setDate(start.getDate() + (meeting.dayOffset < 0 ? -2 : 1))
  start.setHours(meeting.hour, meeting.minute, 0, 0)
  return start
}

export function demoCaseDueAt(now: Date, dueInDays: number): Date {
  const due = new Date(now.getTime())
  due.setDate(due.getDate() + dueInDays)
  due.setHours(17, 0, 0, 0)
  return due
}

export function contactFullName(contact: Pick<DemoContact, 'firstName' | 'lastName'>): string {
  return `${contact.firstName} ${contact.lastName}`
}
