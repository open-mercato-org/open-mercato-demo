/** @jest-environment node */
import type { LegalCaseDocumentItem } from '../data/validators'
import {
  caseCreatePath,
  caseListApiPath,
  caseStatusVariant,
  documentPath,
  pickReviewDocument,
  readCaseDocuments,
  readCaseMeeting,
  readCompanyOptions,
  readDocumentOptions,
  readStartReviewOutcome,
  readUserOptions,
} from '../lib/caseClient'
import { buildCaseMatterReference, buildDefaultCaseReference, toLegalCaseItem } from '../lib/caseItems'

function doc(overrides: Partial<LegalCaseDocumentItem>): LegalCaseDocumentItem {
  return {
    matterId: '9b1d2c3e-4f50-4a61-8b72-0c1d2e3f4a5b',
    documentId: '3f0b8f4e-7c55-4f4e-9d61-2f8a0c1b5d10',
    documentTitle: 'NDA',
    reference: 'LC-1-D1',
    stage: 'review',
    reviewedAt: '2026-12-01T10:00:00.000Z',
    openFindings: { blocking: 0, warning: 0, info: 1 },
    decidedFindings: 0,
    updatedAt: null,
    ...overrides,
  }
}

describe('legal case client helpers', () => {
  it('builds paths for the case pages, documents and filters', () => {
    expect(documentPath('abc')).toBe('/backend/documents/abc')
    expect(caseCreatePath({ clientCompanyId: 'c1', sourceInteractionId: 'm1' })).toBe(
      '/backend/legal_review/cases/create?clientCompanyId=c1&sourceInteractionId=m1',
    )
    expect(caseCreatePath()).toBe('/backend/legal_review/cases/create')
    expect(caseListApiPath({ sourceInteractionId: 'm1' })).toBe('/api/legal_review/cases?page=1&pageSize=50&sourceInteractionId=m1')
  })

  it('picks the document waiting for review first, then one with open findings', () => {
    const reviewed = doc({ matterId: 'a', openFindings: { blocking: 0, warning: 0, info: 0 } })
    const withFindings = doc({ matterId: 'b', openFindings: { blocking: 2, warning: 0, info: 0 } })
    const waiting = doc({ matterId: 'c', stage: 'requested', reviewedAt: null })
    expect(pickReviewDocument([reviewed, withFindings, waiting])?.matterId).toBe('c')
    expect(pickReviewDocument([reviewed, withFindings])?.matterId).toBe('b')
    expect(pickReviewDocument([reviewed])?.matterId).toBe('a')
    expect(pickReviewDocument([])).toBeNull()
  })

  it('maps API payloads to options and items defensively', () => {
    expect(readCompanyOptions({ items: [{ id: 'c1', display_name: 'Harbor Lane' }, { id: 'c2' }, null] })).toEqual([
      { value: 'c1', label: 'Harbor Lane' },
    ])
    expect(readDocumentOptions({ items: [{ id: 'd1', title: 'NDA' }] })).toEqual([{ value: 'd1', label: 'NDA' }])
    expect(readUserOptions({ items: [{ id: 'u1', email: 'a@example.com' }] })).toEqual([{ value: 'u1', label: 'a@example.com' }])
    expect(readCaseDocuments({ items: [doc({}), { broken: true }] })).toHaveLength(1)
    expect(readCaseMeeting({ meeting: { id: 'm1', interactionType: 'legal_meeting', title: 'Kick-off', scheduledAt: null } })).toEqual({
      id: 'm1',
      interactionType: 'legal_meeting',
      title: 'Kick-off',
      scheduledAt: null,
    })
    expect(readCaseMeeting({ meeting: null })).toBeNull()
  })

  it('reads the start-review outcome', () => {
    expect(readStartReviewOutcome({ started: true, instanceId: 'x' })).toBe('started')
    expect(readStartReviewOutcome({ started: false, reason: 'already_running' })).toBe('already_running')
    expect(readStartReviewOutcome(null)).toBe('not_started')
  })

  it('maps statuses to semantic badge variants', () => {
    expect(caseStatusVariant('in_review')).toBe('warning')
    expect(caseStatusVariant('closed')).toBe('success')
    expect(caseStatusVariant('intake')).toBe('neutral')
  })

  it('maps query rows to case items and builds references', () => {
    const item = toLegalCaseItem({
      id: 'c1',
      reference: 'LC-2026-014',
      title: 'NDA',
      client_company_id: 'co1',
      client_name: 'Harbor Lane',
      practice_area: 'unknown',
      status: 'weird',
      organization_id: 'o1',
      updated_at: '2026-12-01T10:00:00.000Z',
    })
    expect(item).toMatchObject({ practiceArea: 'other', status: 'intake', clientName: 'Harbor Lane', updatedAt: '2026-12-01T10:00:00.000Z' })
    expect(buildDefaultCaseReference(new Date('2026-12-01T00:00:00Z'), () => 0)).toBe('LC-2026-100')
    expect(buildCaseMatterReference('LC-2026-014', 2)).toBe('LC-2026-014-D2')
  })
})
