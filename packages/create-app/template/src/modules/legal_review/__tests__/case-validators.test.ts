/** @jest-environment node */
import {
  legalCaseAttachDocumentSchema,
  legalCaseCreateSchema,
  legalCaseListQuerySchema,
  legalCaseUpdateSchema,
  legalMatterCreateSchema,
} from '../data/validators'

const SCOPE = { tenantId: '0b4c1d2e-3f40-4a51-8b62-7c8d9e0f1a2b', organizationId: '5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d' }
const COMPANY_ID = '7e8f9a0b-1c2d-4e3f-8a4b-5c6d7e8f9a0b'
const DOCUMENT_ID = '3f0b8f4e-7c55-4f4e-9d61-2f8a0c1b5d10'
const CASE_ID = '2a3b4c5d-6e7f-4a8b-9c0d-1e2f3a4b5c6d'

describe('legal case validators', () => {
  it('applies defaults and trims the create payload', () => {
    const parsed = legalCaseCreateSchema.parse({
      ...SCOPE,
      reference: ' LC-2026-014 ',
      title: ' Harbor Lane NDA ',
      description: '   ',
      clientCompanyId: COMPANY_ID,
    })
    expect(parsed).toMatchObject({
      reference: 'LC-2026-014',
      title: 'Harbor Lane NDA',
      description: null,
      practiceArea: 'commercial',
      status: 'intake',
    })
  })

  it('rejects an unknown status, practice area or a missing client', () => {
    const base = { ...SCOPE, reference: 'LC-1', title: 'Case', clientCompanyId: COMPANY_ID }
    expect(legalCaseCreateSchema.safeParse({ ...base, status: 'archived' }).success).toBe(false)
    expect(legalCaseCreateSchema.safeParse({ ...base, practiceArea: 'tax' }).success).toBe(false)
    expect(legalCaseCreateSchema.safeParse({ ...base, clientCompanyId: undefined }).success).toBe(false)
  })

  it('keeps update fields optional and allows clearing the meeting link', () => {
    const parsed = legalCaseUpdateSchema.parse({ ...SCOPE, id: CASE_ID, sourceInteractionId: null })
    expect(parsed.sourceInteractionId).toBeNull()
    expect(parsed.title).toBeUndefined()
  })

  it('filters the list by client company and source meeting', () => {
    const parsed = legalCaseListQuerySchema.parse({ clientCompanyId: COMPANY_ID, sourceInteractionId: CASE_ID, pageSize: '10' })
    expect(parsed).toMatchObject({ clientCompanyId: COMPANY_ID, sourceInteractionId: CASE_ID, pageSize: 10, page: 1 })
    expect(legalCaseListQuerySchema.safeParse({ pageSize: 500 }).success).toBe(false)
  })

  it('parses the attach-document input with matter defaults', () => {
    const parsed = legalCaseAttachDocumentSchema.parse({ ...SCOPE, caseId: CASE_ID, documentId: DOCUMENT_ID, jurisdiction: 'us' })
    expect(parsed).toMatchObject({ agreementType: 'mutual_nda', paper: 'counterparty', jurisdiction: 'US', purpose: null })
  })

  it('accepts an optional case id on a matter', () => {
    const parsed = legalMatterCreateSchema.parse({ documentId: DOCUMENT_ID, caseId: CASE_ID, reference: 'LG-1', counterparty: 'Acme' })
    expect(parsed.caseId).toBe(CASE_ID)
  })
})
